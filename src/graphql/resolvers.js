const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const redisService = require('../services/redisService');
const clickhouse = require('../services/clickhouse');
const minioClient = require('../services/minioClient');
const kafkaTracker = require('../services/kafkaTracker');
const orderAssigner = require('../services/orderAssigner');
const {
  getVariantUom,
  parseVariantImages,
  deductWarehousePoolStock
} = require('../services/uomStock');

const JWT_SECRET = process.env.JWT_SECRET || 'alif-shop-customer-secret-key-2026';

function generateDeliveryCode() {
  return String(Math.floor(1000 + Math.random() * 9000));
}

function getVisibleDeliveryCode(order) {
  if (!order) return null;
  const st = String(order.Status || '').toUpperCase();
  if (['DELIVERED', 'CANCELLED', 'RETURNED', 'PENDING_PAYMENT', 'PAYMENT_FAILED'].includes(st)) {
    return null;
  }
  return order.DeliveryCode || null;
}

function signCustomerToken(customer) {
  return jwt.sign(
    { customerID: customer.CustomerID, email: customer.Email, name: customer.Name },
    JWT_SECRET,
    { expiresIn: '7d' }
  );
}

function formatCustomer(c) {
  if (!c) return null;
  return {
    customerID: c.CustomerID,
    name: c.Name || 'AlifMart Customer',
    email: c.Email,
    phone: c.Phone,
    avatarUrl: c.AvatarURL || minioClient.getPublicUrl(minioClient.BUCKETS.AVATARS, 'avatar-rafiq.svg'),
    defaultWarehouseID: c.DefaultWarehouseID || 1,
    createdAt: c.CreatedAt ? new Date(c.CreatedAt).toISOString() : new Date().toISOString()
  };
}

async function formatAddressWithDistance(addr, prisma) {
  const res = await redisService.findNearestWarehouseWithinRadius(addr.Lat, addr.Long, prisma);
  return {
    addressID: addr.AddressID,
    customerID: addr.CustomerID,
    label: addr.Label || 'Saved Address',
    addressLine1: addr.AddressLine1 || '',
    landmark: addr.Landmark || '',
    area: addr.Area || '',
    city: addr.City || 'Hyderabad',
    lat: Number(addr.Lat ?? 17.389),
    lng: Number(addr.Long ?? 78.462),
    isDefault: Boolean(addr.IsDefault),
    distanceKm: res.distanceKm,
    radiusKm: res.radiusKm,
    nearestWarehouseID: res.warehouse ? res.warehouse.WarehouseID : null,
    nearestWarehouseName: res.warehouse ? res.warehouse.Name : null,
    isServiceable: Boolean(res.serviceable)
  };
}

async function getOrCreateWallet(customerID, prisma) {
  let wallet = await prisma.customerWallets.findUnique({ where: { CustomerID: customerID } });
  if (!wallet) {
    wallet = await prisma.customerWallets.create({
      data: { CustomerID: customerID, Balance: 0, Currency: 'INR' }
    });
  }
  const ledger = await prisma.customerWalletLedger.findMany({
    where: { CustomerID: customerID },
    orderBy: { CreatedAt: 'desc' },
    take: 25
  });
  return {
    walletID: wallet.WalletID,
    customerID: wallet.CustomerID,
    balance: Number((wallet.Balance || 0).toFixed(2)),
    currency: wallet.Currency || 'INR',
    ledger: ledger.map((l) => ({
      ledgerID: l.LedgerID,
      type: l.Type,
      amount: l.Amount,
      balanceAfter: l.BalanceAfter,
      description: l.Description,
      referenceID: l.ReferenceID,
      createdAt: new Date(l.CreatedAt).toISOString()
    }))
  };
}

async function buildProductsWithStock(prisma, { warehouseID, categoryID, query, limit }) {
  const stockMap = await redisService.getWarehouseStockMap(warehouseID, prisma);
  const categories = await prisma.categories.findMany();
  const subCategories = await prisma.subCategories.findMany();

  const catById = new Map(categories.map((c) => [c.CategoryID, c]));
  const subCatById = new Map(subCategories.map((s) => [s.SubCategoryID, s]));

  const where = { IsActive: true };
  if (categoryID) {
    const matchingSubIds = subCategories
      .filter((s) => s.CategoryID === Number(categoryID))
      .map((s) => s.SubCategoryID);
    if (matchingSubIds.length === 0) return [];
    where.SubCategoryID = { in: matchingSubIds };
  }
  if (query && query.trim()) {
    where.ProductName = { contains: query.trim(), mode: 'insensitive' };
  }

  const dbProducts = await prisma.products.findMany({
    where,
    orderBy: { ProductID: 'asc' },
    take: limit || 100
  });

  if (dbProducts.length === 0) return [];

  const productIds = dbProducts.map((p) => p.ProductID);
  const variants = await prisma.variants.findMany({
    where: { ProductID: { in: productIds }, IsActive: true },
    orderBy: { VariantID: 'asc' }
  });

  const result = dbProducts.map((p) => {
    const sub = subCatById.get(p.SubCategoryID);
    const cat = sub ? catById.get(sub.CategoryID) : null;
    const prodVariants = variants.filter((v) => v.ProductID === p.ProductID);

    const mappedVariants = prodVariants.map((v) => {
      const mrp = parseFloat(v.MRP) || v.SalePrice || 40;
      const salePrice = Number(v.SalePrice || mrp);
      const discountPercent = mrp > salePrice ? Math.round(((mrp - salePrice) / mrp) * 100) : 0;
      const stockQty = stockMap[String(v.VariantID)] ?? 0;
      const { baseUnit, conversionFactor } = getVariantUom(v);
      const images = parseVariantImages(v.ImageURL, v.Images);
      if (images.length === 0 && p.ImageURL) images.push(p.ImageURL);
      return {
        variantID: v.VariantID,
        productID: p.ProductID,
        sku: v.SKU || `SKU-${v.VariantID}`,
        unit: v.Unit || '1 pack',
        baseUnit,
        conversionFactor,
        mrp,
        salePrice,
        discountPercent,
        imageUrl: images[0] || v.ImageURL || p.ImageURL,
        images,
        stockQty,
        baseStockQty: stockQty * conversionFactor
      };
    });

    const primary = mappedVariants[0] || {
      variantID: p.ProductID,
      sku: `SKU-${p.ProductID}`,
      unit: '1 pack',
      baseUnit: 'PCS',
      conversionFactor: 1,
      mrp: 50,
      salePrice: 40,
      discountPercent: 20,
      imageUrl: p.ImageURL,
      images: p.ImageURL ? [p.ImageURL] : [],
      stockQty: 0,
      baseStockQty: 0
    };

    const totalStock = mappedVariants.reduce((sum, v) => sum + v.stockQty, 0);
    const productImages = parseVariantImages(p.ImageURL || primary.imageUrl, null);
    (primary.images || []).forEach((img) => {
      if (img && !productImages.includes(img)) productImages.push(img);
    });

    return {
      productID: p.ProductID,
      categoryID: cat ? cat.CategoryID : null,
      categoryName: cat ? cat.CategoryName : 'Essentials',
      subCategoryID: p.SubCategoryID,
      name: p.ProductName || 'Item',
      description: p.ProductDescription || 'Freshly stocked at AlifMart 10-min dark store.',
      imageUrl: primary.imageUrl || p.ImageURL,
      images: productImages,
      taxRate: Number(p.TaxRate || 5),
      variantID: primary.variantID,
      sku: primary.sku,
      unit: primary.unit,
      mrp: primary.mrp,
      salePrice: primary.salePrice,
      discountPercent: primary.discountPercent,
      stockQty: primary.stockQty > 0 ? primary.stockQty : (totalStock > 0 ? totalStock : 0),
      warehouseID: Number(warehouseID),
      variants: mappedVariants,
      nutritionSpecs: [
        `Dark Store: WH #${warehouseID}`,
        `Unit Pack: ${primary.unit} (1 ${primary.unit} = ${primary.conversionFactor} ${primary.baseUnit})`,
        `Tax Included: ${p.TaxRate || 5}% GST`,
        '10-Min Cold-Chain Fulfilled'
      ]
    };
  });

  return result;
}

async function validateItemsAgainstWarehouse(items, warehouseID, prisma, customerId = 0) {
  const stockMap = await redisService.getWarehouseStockMap(warehouseID, prisma, true);
  const variantIds = items.map((i) => Number(i.variantID));
  const variants = await prisma.variants.findMany({ where: { VariantID: { in: variantIds } } });
  const productIds = variants.map((v) => v.ProductID);
  const products = await prisma.products.findMany({ where: { ProductID: { in: productIds } } });

  const varById = new Map(variants.map((v) => [v.VariantID, v]));
  const prodById = new Map(products.map((p) => [p.ProductID, p]));

  const validatedItems = [];
  const issues = [];
  let subtotal = 0;
  let mrpTotal = 0;
  let valid = true;

  const poolConsumedBase = {};
  for (const input of items) {
    const v = varById.get(Number(input.variantID));
    const p = v ? prodById.get(v.ProductID) : null;
    const { baseUnit, conversionFactor } = getVariantUom(v);
    const poolKey = v ? `${v.ProductID}:${baseUnit}` : `var:${input.variantID}`;
    const rawAvailableStock = stockMap[String(input.variantID)] ?? 0;
    const usedBaseElsewhere = poolConsumedBase[poolKey] || 0;
    const remainingPoolBase = Math.max(0, (rawAvailableStock * conversionFactor) - usedBaseElsewhere);
    const availableStock = Math.floor((remainingPoolBase + 1e-9) / conversionFactor);
    const requestedQty = Math.max(1, Number(input.qty) || 1);
    const approvedQty = Math.min(requestedQty, availableStock);
    const outOfStock = availableStock <= 0;
    poolConsumedBase[poolKey] = usedBaseElsewhere + (approvedQty * conversionFactor);

    if (outOfStock || requestedQty > availableStock) {
      valid = false;
      const itemName = p ? p.ProductName : `Variant #${input.variantID}`;
      issues.push(
        outOfStock
          ? `${itemName} is currently out of stock in WH #${warehouseID}.`
          : `Only ${availableStock} unit(s) of ${itemName} available in WH #${warehouseID}.`
      );
      clickhouse.logStockoutMiss({
        customerId,
        warehouseId: warehouseID,
        productId: p ? p.ProductID : input.productID,
        variantId: input.variantID,
        requestedQty,
        availableQty: availableStock,
        reason: outOfStock ? 'CART_OUT_OF_STOCK' : 'CART_EXCEEDS_STOCK'
      });
    }

    const price = Number(v ? v.SalePrice : 0);
    const mrp = parseFloat(v ? v.MRP : price) || price;
    const lineTotal = Number((price * approvedQty).toFixed(2));
    subtotal += lineTotal;
    mrpTotal += mrp * approvedQty;

    validatedItems.push({
      productID: p ? p.ProductID : Number(input.productID),
      variantID: Number(input.variantID),
      name: p ? p.ProductName : `Item #${input.variantID}`,
      unit: v ? v.Unit : 'pack',
      imageUrl: (v && v.ImageURL) || (p && p.ImageURL) || '',
      price,
      mrp,
      requestedQty,
      approvedQty,
      availableStock,
      lineTotal,
      outOfStock
    });
  }

  subtotal = Number(subtotal.toFixed(2));
  mrpTotal = Number(mrpTotal.toFixed(2));
  const savings = Number(Math.max(0, mrpTotal - subtotal).toFixed(2));
  const deliveryFee = subtotal >= 199 || subtotal === 0 ? 0 : 25;
  const handlingFee = subtotal === 0 ? 0 : 5;
  const tax = Number((subtotal * 0.05).toFixed(2));
  const grandTotal = Number((subtotal + deliveryFee + handlingFee + tax).toFixed(2));

  return {
    valid: valid && validatedItems.length > 0,
    warehouseID: Number(warehouseID),
    items: validatedItems,
    subtotal,
    mrpTotal,
    savings,
    deliveryFee,
    handlingFee,
    tax,
    grandTotal,
    issues
  };
}

async function formatOrderSummary(order, prisma) {
  const store = await prisma.stores.findUnique({ where: { StoreID: order.StoreID } });
  const wh = store ? await prisma.warehouses.findUnique({ where: { WarehouseID: store.WarehouseID } }) : null;
  const address = order.AddressID
    ? await prisma.customerAddresses.findUnique({ where: { AddressID: order.AddressID } })
    : null;
  const orderItems = await prisma.orderItems.findMany({ where: { OrderID: order.OrderID } });
  const variantIds = orderItems.map((i) => i.VariantID);
  const variants = await prisma.variants.findMany({ where: { VariantID: { in: variantIds } } });
  const productIds = variants.map((v) => v.ProductID);
  const products = await prisma.products.findMany({ where: { ProductID: { in: productIds } } });

  const varById = new Map(variants.map((v) => [v.VariantID, v]));
  const prodById = new Map(products.map((p) => [p.ProductID, p]));

  const items = orderItems.map((oi) => {
    const v = varById.get(oi.VariantID);
    const p = v ? prodById.get(v.ProductID) : null;
    return {
      orderItemID: oi.OrderItemID,
      orderID: oi.OrderID,
      variantID: oi.VariantID,
      productID: p ? p.ProductID : null,
      name: p ? p.ProductName : `Item #${oi.VariantID}`,
      unit: v ? v.Unit : 'pack',
      imageUrl: (v && v.ImageURL) || (p && p.ImageURL) || '',
      qty: oi.Qty || 1,
      price: Number(oi.Price || 0),
      subtotal: parseFloat(oi.Subtotal || 0) || Number(oi.Price || 0) * (oi.Qty || 1),
      status: oi.Status || 'ORDERED'
    };
  });

  let resolvedOrder = order;
  const orderStatusUpper = String(order.Status || '').toUpperCase();
  if (!resolvedOrder.DeliveryCode && !['DELIVERED', 'CANCELLED', 'RETURNED', 'PENDING_PAYMENT', 'PAYMENT_FAILED'].includes(orderStatusUpper)) {
    const newCode = generateDeliveryCode();
    resolvedOrder = await prisma.orders.update({
      where: { OrderID: order.OrderID },
      data: { DeliveryCode: newCode }
    }).catch(() => ({ ...order, DeliveryCode: newCode }));
  }

  return {
    orderID: resolvedOrder.OrderID,
    orderNo: `ALIF-${String(resolvedOrder.OrderID).padStart(5, '0')}`,
    customerID: resolvedOrder.CustomerID,
    storeID: resolvedOrder.StoreID,
    warehouseID: wh ? wh.WarehouseID : 1,
    warehouseName: wh ? wh.Name : 'Chanchalguda Dark Store',
    warehouseLat: wh ? wh.Lat : 17.3841,
    warehouseLng: wh ? wh.Long : 78.4564,
    addressText: address ? `${address.AddressLine1}, ${address.Area || address.City}` : 'Chanchalguda, Hyderabad',
    address: address ? await formatAddressWithDistance(address, prisma) : null,
    totalMRP: parseFloat(resolvedOrder.TotalMRP || resolvedOrder.FinalAmount || 0),
    totalDiscount: Number(resolvedOrder.TotalDiscount || 0),
    tax: Number(resolvedOrder.Tax || 0),
    deliveryFee: Number(resolvedOrder.DeliveryFee || 0),
    finalAmount: Number(resolvedOrder.FinalAmount || 0),
    status: resolvedOrder.Status || 'PLACED',
    orderType: resolvedOrder.OrderType || 'NORMAL',
    dispatchBinId: resolvedOrder.DispatchBinID || null,
    paymentStatus: resolvedOrder.PaymentStatus || 'PENDING',
    paymentMethod: resolvedOrder.PaymentMethod || 'UPI',
    deliveryTimeEstimate: resolvedOrder.DeliveryTimeEstimate || '10 mins',
    deliveryCode: getVisibleDeliveryCode(resolvedOrder),
    createdAt: resolvedOrder.CreatedAt ? new Date(resolvedOrder.CreatedAt).toISOString() : new Date().toISOString(),
    itemsCount: items.reduce((s, i) => s + i.qty, 0),
    items
  };
}

const otpStore = new Map();

const resolvers = {
  Query: {
    nearestWarehouse: async (_, { lat, lng }, { prisma }) => {
      const res = await redisService.findNearestWarehouseWithinRadius(lat, lng, prisma);
      return {
        serviceable: res.serviceable,
        radiusKm: res.radiusKm,
        distanceKm: res.distanceKm,
        warehouse: res.warehouse
          ? {
              warehouseID: res.warehouse.WarehouseID,
              name: res.warehouse.Name || `Warehouse #${res.warehouse.WarehouseID}`,
              address: res.warehouse.Address,
              lat: res.warehouse.Lat,
              lng: res.warehouse.Long,
              contact: res.warehouse.Contact,
              status: res.warehouse.Status,
              distanceKm: res.distanceKm,
              radiusKm: res.radiusKm
            }
          : null,
        message: res.serviceable
          ? `Delivering in 10 mins from ${res.warehouse.Name} (${res.distanceKm} km away)`
          : `Sorry, AlifMart is not serviceable at this location yet (outside ${res.radiusKm} km radius)`
      };
    },

    warehouses: async (_, __, { prisma }) => {
      const list = await prisma.warehouses.findMany({ orderBy: { WarehouseID: 'asc' } });
      return list.map((w) => ({
        warehouseID: w.WarehouseID,
        name: w.Name || `WH #${w.WarehouseID}`,
        address: w.Address,
        lat: w.Lat,
        lng: w.Long,
        contact: w.Contact,
        status: w.Status,
        distanceKm: null,
        radiusKm: w.RadiusKm != null && w.RadiusKm > 0 ? w.RadiusKm : 3.1
      }));
    },

    categories: async (_, { warehouseID }, { prisma }) => {
      const cats = await prisma.categories.findMany({ orderBy: { CategoryID: 'asc' } });
      const products = await buildProductsWithStock(prisma, { warehouseID });
      return cats.map((c) => {
        const catProducts = products.filter((p) => p.categoryID === c.CategoryID);
        return {
          categoryID: c.CategoryID,
          name: c.CategoryName || 'Category',
          imageUrl: c.CategoryImageURL,
          productCount: catProducts.length,
          inStockCount: catProducts.filter((p) => p.stockQty > 0).length
        };
      });
    },

    products: async (_, { warehouseID, categoryID, query, limit }, { prisma, customer }) => {
      const items = await buildProductsWithStock(prisma, { warehouseID, categoryID, query, limit });
      if (query && query.trim()) {
        clickhouse.logSearchQuery({
          customerId: customer ? customer.customerID : 0,
          warehouseId: warehouseID,
          query,
          resultsCount: items.length
        });
      }
      if (items.length > 0) {
        clickhouse.logProductImpression({
          customerId: customer ? customer.customerID : 0,
          warehouseId: warehouseID,
          productId: items[0].productID,
          variantId: items[0].variantID,
          stockQty: items[0].stockQty,
          source: categoryID ? 'category' : query ? 'search' : 'home'
        });
      }
      return items;
    },

    product: async (_, { productID, warehouseID }, { prisma, customer }) => {
      const items = await buildProductsWithStock(prisma, { warehouseID });
      const found = items.find((p) => p.productID === Number(productID)) || null;
      if (found) {
        clickhouse.logProductImpression({
          customerId: customer ? customer.customerID : 0,
          warehouseId: warehouseID,
          productId: found.productID,
          variantId: found.variantID,
          stockQty: found.stockQty,
          source: 'detail'
        });
      }
      return found;
    },

    searchSuggestions: async (_, { warehouseID, query }, { prisma, customer }) => {
      const items = await buildProductsWithStock(prisma, { warehouseID, query, limit: 8 });
      if (query && query.trim()) {
        clickhouse.logSearchQuery({
          customerId: customer ? customer.customerID : 0,
          warehouseId: warehouseID,
          query,
          resultsCount: items.length
        });
      }
      return items;
    },

    me: async (_, __, { prisma, customer }) => {
      if (!customer) return null;
      const dbCust = await prisma.customers.findUnique({ where: { CustomerID: customer.customerID } });
      return formatCustomer(dbCust);
    },

    customerProfile: async (_, { customerID }, { prisma }) => {
      const dbCust = await prisma.customers.findUnique({ where: { CustomerID: customerID } });
      if (!dbCust) return null;
      const addresses = await prisma.customerAddresses.findMany({
        where: { CustomerID: customerID },
        orderBy: [{ IsDefault: 'desc' }, { AddressID: 'asc' }]
      });
      const formattedAddresses = await Promise.all(addresses.map((a) => formatAddressWithDistance(a, prisma)));
      const wallet = await getOrCreateWallet(customerID, prisma);
      const recentOrdersCount = await prisma.orders.count({ where: { CustomerID: customerID } });
      return {
        customer: formatCustomer(dbCust),
        addresses: formattedAddresses,
        wallet,
        recentOrdersCount
      };
    },

    customerAddresses: async (_, { customerID }, { prisma }) => {
      const addresses = await prisma.customerAddresses.findMany({
        where: { CustomerID: customerID },
        orderBy: [{ IsDefault: 'desc' }, { AddressID: 'asc' }]
      });
      return Promise.all(addresses.map((a) => formatAddressWithDistance(a, prisma)));
    },

    wallet: async (_, { customerID }, { prisma }) => {
      return getOrCreateWallet(customerID, prisma);
    },

    supportTickets: async (_, { customerID }, { prisma }) => {
      const rows = await prisma.supportTickets.findMany({
        where: { CustomerID: customerID },
        orderBy: { CreatedAt: 'desc' }
      });
      return rows.map((t) => ({
        ticketID: t.TicketID,
        customerID: t.CustomerID,
        orderID: t.OrderID,
        category: t.Category,
        subject: t.Subject,
        message: t.Message,
        status: t.Status,
        resolution: t.Resolution,
        createdAt: new Date(t.CreatedAt).toISOString()
      }));
    },

    notifications: async (_, { customerID, warehouseID }, { prisma }) => {
      const where = {};
      if (customerID && warehouseID) {
        where.OR = [{ CustomerID: customerID }, { WarehouseID: warehouseID }];
      } else if (customerID) {
        where.CustomerID = customerID;
      } else if (warehouseID) {
        where.WarehouseID = warehouseID;
      }
      const rows = await prisma.customerNotifications.findMany({
        where,
        orderBy: { CreatedAt: 'desc' },
        take: 30
      });
      return rows.map((n) => ({
        notificationID: n.NotificationID,
        type: n.Type,
        title: n.Title,
        message: n.Message,
        targetRoute: n.TargetRoute,
        isRead: n.IsRead,
        createdAt: new Date(n.CreatedAt).toISOString()
      }));
    },

    validateCart: async (_, { warehouseID, items }, { prisma, customer }) => {
      return validateItemsAgainstWarehouse(items, warehouseID, prisma, customer ? customer.customerID : 0);
    },

    orders: async (_, { customerID }, { prisma }) => {
      const list = await prisma.orders.findMany({
        where: { CustomerID: customerID },
        orderBy: { OrderID: 'desc' },
        take: 30
      });
      return Promise.all(list.map((o) => formatOrderSummary(o, prisma)));
    },

    order: async (_, { orderID }, { prisma }) => {
      const ord = await prisma.orders.findUnique({ where: { OrderID: orderID } });
      if (!ord) return null;
      const formatted = await formatOrderSummary(ord, prisma);
      const lockTtlSeconds = await redisService.getOrderLockTTL(orderID);
      return { ...formatted, lockTtlSeconds };
    },

    orderLockStatus: async (_, { orderID }) => {
      const ttlSeconds = await redisService.getOrderLockTTL(orderID);
      return { orderID, locked: ttlSeconds > 0, ttlSeconds };
    },

    replacementEligibility: async (_, { orderID, orderItemID, warehouseID }, { prisma }) => {
      const orderItem = await prisma.orderItems.findUnique({ where: { OrderItemID: orderItemID } });
      if (!orderItem || orderItem.OrderID !== orderID) {
        throw new Error('Order item not found');
      }
      const variant = await prisma.variants.findUnique({ where: { VariantID: orderItem.VariantID } });
      const product = variant ? await prisma.products.findUnique({ where: { ProductID: variant.ProductID } }) : null;
      const liveStockQty = await redisService.getVariantStock(warehouseID, orderItem.VariantID, prisma);
      const qtyNeeded = orderItem.Qty || 1;
      const canReplace = liveStockQty >= qtyNeeded;

      return {
        eligible: true,
        orderID,
        orderItemID,
        variantID: orderItem.VariantID,
        itemName: product ? product.ProductName : `Item #${orderItem.VariantID}`,
        itemPrice: Number(orderItem.Price || 0) * qtyNeeded,
        qty: qtyNeeded,
        warehouseID,
        liveStockQty,
        recommendedResolution: canReplace ? 'INSTANT_REPLACEMENT' : 'WALLET_REFUND',
        reasonNote: canReplace
          ? `In stock at WH #${warehouseID} (${liveStockQty} available) — eligible for 10-min zero-cost replacement!`
          : `Out of stock at WH #${warehouseID} — instant AlifMart Wallet refund recommended.`
      };
    },

    replacementByOrder: async (_, { orderID }, { prisma }) => {
      const reqRow = await prisma.replacementRequests.findFirst({
        where: {
          OR: [{ ReplacementOrderID: orderID }, { OrderID: orderID }]
        },
        orderBy: { ReplacementID: 'desc' }
      });
      if (!reqRow) return null;
      const variant = await prisma.variants.findUnique({ where: { VariantID: reqRow.VariantID } });
      const product = variant ? await prisma.products.findUnique({ where: { ProductID: variant.ProductID } }) : null;
      return {
        replacementID: reqRow.ReplacementID,
        orderID: reqRow.OrderID,
        orderItemID: reqRow.OrderItemID,
        variantID: reqRow.VariantID,
        itemName: product ? product.ProductName : `Item #${reqRow.VariantID}`,
        reason: reqRow.Reason,
        photoProofUrl: reqRow.PhotoProofURL,
        resolutionType: reqRow.ResolutionType,
        replacementOrderID: reqRow.ReplacementOrderID,
        refundAmount: reqRow.RefundAmount,
        status: reqRow.Status,
        createdAt: new Date(reqRow.CreatedAt).toISOString()
      };
    },

    presignedProofUpload: async (_, { filename }) => {
      const safeName = `${Date.now()}-${String(filename || 'proof.jpg').replace(/[^a-zA-Z0-9._-]/g, '_')}`;
      const uploadUrl = await minioClient.getPresignedUploadUrl(minioClient.BUCKETS.REPLACEMENTS, safeName, 300);
      const publicUrl = minioClient.getPublicUrl(minioClient.BUCKETS.REPLACEMENTS, safeName);
      return { uploadUrl, publicUrl, objectKey: safeName };
    },

    customerReturns: async (_, { customerID }, { prisma }) => {
      const list = await prisma.orderReturns.findMany({
        where: { CustomerID: customerID },
        orderBy: { ReturnID: 'desc' },
        take: 30
      });
      const results = [];
      for (const r of list) {
        const retItems = await prisma.orderReturnItems.findMany({ where: { ReturnID: r.ReturnID } });
        const orderItems = await prisma.orderItems.findMany({ where: { OrderID: r.OrderID } });
        const varIds = orderItems.map((oi) => oi.VariantID);
        const vars = varIds.length ? await prisma.variants.findMany({ where: { VariantID: { in: varIds } } }) : [];
        const prods = vars.length ? await prisma.products.findMany({ where: { ProductID: { in: vars.map((v) => v.ProductID) } } }) : [];
        const varMap = new Map(vars.map((v) => [v.VariantID, v]));
        const prodMap = new Map(prods.map((p) => [p.ProductID, p]));
        const rUser = r.RiderUserID ? await prisma.users.findUnique({ where: { UserID: r.RiderUserID } }).catch(() => null) : null;
        const pUser = r.PickerUserID ? await prisma.users.findUnique({ where: { UserID: r.PickerUserID } }).catch(() => null) : null;
        results.push({
          returnID: r.ReturnID,
          returnNo: `RET-${String(r.ReturnID).padStart(5, '0')}`,
          orderID: r.OrderID,
          orderNo: `ALIF-${String(r.OrderID).padStart(5, '0')}`,
          customerID: r.CustomerID,
          reason: r.Reason,
          resolutionType: r.ResolutionType || 'WALLET_REFUND',
          totalRefundAmount: Number(r.TotalRefundAmount || 0),
          status: r.Status || 'PENDING',
          pickupCode: r.PickupCode || null,
          riderName: rUser ? `${rUser.UserNameFirst} ${rUser.UserNameLast || ''}`.trim() : null,
          pickerName: pUser ? `${pUser.UserNameFirst} ${pUser.UserNameLast || ''}`.trim() : null,
          createdAt: r.CreatedAt ? new Date(r.CreatedAt).toISOString() : new Date().toISOString(),
          items: retItems.map((ri) => {
            const oi = orderItems.find((x) => x.OrderItemID === ri.OrderItemID);
            const v = oi ? varMap.get(oi.VariantID) : null;
            const p = v ? prodMap.get(v.ProductID) : null;
            return {
              returnItemID: ri.ReturnItemID,
              orderItemID: ri.OrderItemID,
              name: p?.ProductName || `Item #${ri.OrderItemID}`,
              unit: v?.Unit || 'pack',
              qty: ri.Qty || 1,
              price: Number(ri.Price || 0),
              reason: ri.Reason || r.Reason
            };
          })
        });
      }
      return results;
    },

    orderReturn: async (_, { returnID }, { prisma }) => {
      const r = await prisma.orderReturns.findUnique({ where: { ReturnID: returnID } });
      if (!r) return null;
      const retItems = await prisma.orderReturnItems.findMany({ where: { ReturnID: r.ReturnID } });
      const orderItems = await prisma.orderItems.findMany({ where: { OrderID: r.OrderID } });
      const varIds = orderItems.map((oi) => oi.VariantID);
      const vars = varIds.length ? await prisma.variants.findMany({ where: { VariantID: { in: varIds } } }) : [];
      const prods = vars.length ? await prisma.products.findMany({ where: { ProductID: { in: vars.map((v) => v.ProductID) } } }) : [];
      const varMap = new Map(vars.map((v) => [v.VariantID, v]));
      const prodMap = new Map(prods.map((p) => [p.ProductID, p]));
      const rUser = r.RiderUserID ? await prisma.users.findUnique({ where: { UserID: r.RiderUserID } }).catch(() => null) : null;
      const pUser = r.PickerUserID ? await prisma.users.findUnique({ where: { UserID: r.PickerUserID } }).catch(() => null) : null;
      return {
        returnID: r.ReturnID,
        returnNo: `RET-${String(r.ReturnID).padStart(5, '0')}`,
        orderID: r.OrderID,
        orderNo: `ALIF-${String(r.OrderID).padStart(5, '0')}`,
        customerID: r.CustomerID,
        reason: r.Reason,
        resolutionType: r.ResolutionType || 'WALLET_REFUND',
        totalRefundAmount: Number(r.TotalRefundAmount || 0),
        status: r.Status || 'PENDING',
        pickupCode: r.PickupCode || null,
        riderName: rUser ? `${rUser.UserNameFirst} ${rUser.UserNameLast || ''}`.trim() : null,
        pickerName: pUser ? `${pUser.UserNameFirst} ${pUser.UserNameLast || ''}`.trim() : null,
        createdAt: r.CreatedAt ? new Date(r.CreatedAt).toISOString() : new Date().toISOString(),
        items: retItems.map((ri) => {
          const oi = orderItems.find((x) => x.OrderItemID === ri.OrderItemID);
          const v = oi ? varMap.get(oi.VariantID) : null;
          const p = v ? prodMap.get(v.ProductID) : null;
          return {
            returnItemID: ri.ReturnItemID,
            orderItemID: ri.OrderItemID,
            name: p?.ProductName || `Item #${ri.OrderItemID}`,
            unit: v?.Unit || 'pack',
            qty: ri.Qty || 1,
            price: Number(ri.Price || 0),
            reason: ri.Reason || r.Reason
          };
        })
      };
    }
  },

  Mutation: {
    signup: async (_, { name, email, phone, password, lat, lng, addressLine1 }, { prisma }) => {
      const existing = await prisma.customers.findFirst({
        where: { OR: [{ Email: email }, { Phone: phone }] }
      });
      if (existing) {
        throw new Error('Account already exists with this email or phone');
      }

      const passwordHash = await bcrypt.hash(password, 10);
      let defaultWarehouseID = 1;
      if (lat != null && lng != null) {
        const geo = await redisService.findNearestWarehouseWithinRadius(lat, lng, prisma);
        if (geo.warehouse) defaultWarehouseID = geo.warehouse.WarehouseID;
      }

      const customer = await prisma.customers.create({
        data: {
          Name: name,
          Email: email,
          Phone: phone,
          Status: 'Active',
          PasswordHash: passwordHash,
          AvatarURL: minioClient.getPublicUrl(minioClient.BUCKETS.AVATARS, 'avatar-rafiq.svg'),
          DefaultWarehouseID: defaultWarehouseID
        }
      });

      await prisma.customerWallets.create({
        data: { CustomerID: customer.CustomerID, Balance: 100, Currency: 'INR' }
      });

      const addresses = [];
      if (lat != null && lng != null) {
        const addr = await prisma.customerAddresses.create({
          data: {
            CustomerID: customer.CustomerID,
            Label: 'Home',
            AddressLine1: addressLine1 || 'Pinned GPS Location',
            Area: 'Hyderabad',
            City: 'Hyderabad',
            Lat: lat,
            Long: lng,
            IsDefault: true
          }
        });
        addresses.push(await formatAddressWithDistance(addr, prisma));
      }

      return {
        token: signCustomerToken(customer),
        customer: formatCustomer(customer),
        addresses,
        mergedCartItems: []
      };
    },

    login: async (_, { identifier, password, guestCart }, { prisma }) => {
      const customer = await prisma.customers.findFirst({
        where: { OR: [{ Email: identifier }, { Phone: identifier }] }
      });
      if (!customer) {
        throw new Error('No customer account found with that email or phone');
      }
      if (customer.PasswordHash) {
        const ok = await bcrypt.compare(password, customer.PasswordHash);
        if (!ok) throw new Error('Invalid password');
      }

      const addresses = await prisma.customerAddresses.findMany({
        where: { CustomerID: customer.CustomerID },
        orderBy: [{ IsDefault: 'desc' }, { AddressID: 'asc' }]
      });
      const formattedAddresses = await Promise.all(addresses.map((a) => formatAddressWithDistance(a, prisma)));

      let mergedCartItems = [];
      if (guestCart && guestCart.length > 0) {
        const whId = customer.DefaultWarehouseID || 1;
        const validated = await validateItemsAgainstWarehouse(guestCart, whId, prisma, customer.CustomerID);
        mergedCartItems = validated.items;
      }

      return {
        token: signCustomerToken(customer),
        customer: formatCustomer(customer),
        addresses: formattedAddresses,
        mergedCartItems
      };
    },

    requestOtp: async (_, { identifier }, { prisma }) => {
      const customer = await prisma.customers.findFirst({
        where: { OR: [{ Email: identifier }, { Phone: identifier }] }
      });
      if (!customer) {
        throw new Error('Account not found');
      }
      const otp = String(Math.floor(100000 + Math.random() * 900000));
      otpStore.set(identifier.toLowerCase(), { otp, expiresAt: Date.now() + 10 * 60 * 1000 });
      return {
        sent: true,
        message: `OTP sent to ${identifier} (valid for 10 mins)`,
        demoOtp: otp
      };
    },

    resetPasswordWithOtp: async (_, { identifier, otp, newPassword }, { prisma }) => {
      const entry = otpStore.get(identifier.toLowerCase());
      if (!entry || entry.otp !== otp || entry.expiresAt < Date.now()) {
        throw new Error('Invalid or expired OTP');
      }
      const customer = await prisma.customers.findFirst({
        where: { OR: [{ Email: identifier }, { Phone: identifier }] }
      });
      if (!customer) throw new Error('Account not found');
      const passwordHash = await bcrypt.hash(newPassword, 10);
      await prisma.customers.update({
        where: { CustomerID: customer.CustomerID },
        data: { PasswordHash: passwordHash }
      });
      otpStore.delete(identifier.toLowerCase());
      return true;
    },

    updateProfile: async (_, { customerID, name, phone, avatarBase64 }, { prisma }) => {
      const data = {};
      if (name) data.Name = name;
      if (phone) data.Phone = phone;
      if (avatarBase64) {
        data.AvatarURL = await minioClient.uploadBase64(
          minioClient.BUCKETS.AVATARS,
          `customer-${customerID}-${Date.now()}.png`,
          avatarBase64
        );
      }
      const updated = await prisma.customers.update({
        where: { CustomerID: customerID },
        data
      });
      return formatCustomer(updated);
    },

    addAddress: async (_, args, { prisma }) => {
      if (args.isDefault) {
        await prisma.customerAddresses.updateMany({
          where: { CustomerID: args.customerID },
          data: { IsDefault: false }
        });
      }
      const created = await prisma.customerAddresses.create({
        data: {
          CustomerID: args.customerID,
          Label: args.label,
          AddressLine1: args.addressLine1,
          Landmark: args.landmark || '',
          Area: args.area || '',
          City: args.city || 'Hyderabad',
          Lat: args.lat,
          Long: args.lng,
          IsDefault: Boolean(args.isDefault)
        }
      });
      return formatAddressWithDistance(created, prisma);
    },

    deleteAddress: async (_, { customerID, addressID }, { prisma }) => {
      await prisma.customerAddresses.deleteMany({
        where: { AddressID: addressID, CustomerID: customerID }
      });
      return true;
    },

    setDefaultAddress: async (_, { customerID, addressID }, { prisma }) => {
      await prisma.customerAddresses.updateMany({
        where: { CustomerID: customerID },
        data: { IsDefault: false }
      });
      const updated = await prisma.customerAddresses.update({
        where: { AddressID: addressID },
        data: { IsDefault: true }
      });
      return formatAddressWithDistance(updated, prisma);
    },

    topUpWallet: async (_, { customerID, amount, method }, { prisma }) => {
      if (amount <= 0) throw new Error('Top-up amount must be greater than zero');
      let wallet = await prisma.customerWallets.findUnique({ where: { CustomerID: customerID } });
      if (!wallet) {
        wallet = await prisma.customerWallets.create({
          data: { CustomerID: customerID, Balance: 0, Currency: 'INR' }
        });
      }
      const newBalance = Number(((wallet.Balance || 0) + amount).toFixed(2));
      await prisma.customerWallets.update({
        where: { WalletID: wallet.WalletID },
        data: { Balance: newBalance }
      });
      await prisma.customerWalletLedger.create({
        data: {
          WalletID: wallet.WalletID,
          CustomerID: customerID,
          Type: 'TOPUP',
          Amount: amount,
          BalanceAfter: newBalance,
          Description: `Wallet top-up via ${method}`,
          ReferenceID: `TOPUP-${Date.now()}`
        }
      });
      return getOrCreateWallet(customerID, prisma);
    },

    createSupportTicket: async (_, { customerID, orderID, category, subject, message }, { prisma }) => {
      const t = await prisma.supportTickets.create({
        data: {
          CustomerID: customerID,
          OrderID: orderID || null,
          Category: category,
          Subject: subject,
          Message: message,
          Status: 'OPEN',
          Resolution: 'Assigned to 10-Min Quick Support Desk'
        }
      });
      return {
        ticketID: t.TicketID,
        customerID: t.CustomerID,
        orderID: t.OrderID,
        category: t.Category,
        subject: t.Subject,
        message: t.Message,
        status: t.Status,
        resolution: t.Resolution,
        createdAt: new Date(t.CreatedAt).toISOString()
      };
    },

    markNotificationRead: async (_, { notificationID }, { prisma }) => {
      await prisma.customerNotifications.update({
        where: { NotificationID: notificationID },
        data: { IsRead: true }
      });
      return true;
    },

    syncSessionCart: async (_, { sessionID, warehouseID, items }) => {
      await redisService.saveSessionCart(sessionID, { warehouseID, items, updatedAt: Date.now() });
      return true;
    },

    createOrderFromCart: async (_, { customerID, warehouseID, addressID, deliveryAddress, lat, lng, couponCode, items }, { prisma }) => {
      if (!items || items.length === 0) throw new Error('Cart is empty');
      const validation = await validateItemsAgainstWarehouse(items, warehouseID, prisma, customerID);
      if (!validation.valid) {
        throw new Error(validation.issues.join(' '));
      }

      let couponDiscount = 0;
      let couponId = 0;
      if (couponCode && couponCode.trim()) {
        const coupon = await prisma.coupons.findFirst({
          where: { Code: couponCode.trim().toUpperCase(), IsActive: true }
        });
        if (coupon) {
          couponId = coupon.CouponID;
          couponDiscount = coupon.DiscountType === 1
            ? Math.min(coupon.MaxDiscount || 50, Math.round((validation.subtotal * (coupon.Value || 10)) / 100))
            : Math.min(coupon.MaxDiscount || 50, coupon.Value || 0);
        }
      }

      const whStores = await prisma.stores.findMany({
        where: { WarehouseID: warehouseID, Status: { in: ['Active', 'active', 'ACTIVE'] } },
        orderBy: { StoreID: 'asc' }
      });
      const floorStore = whStores.find(redisService.isSellableStore) || whStores[0];
      if (!floorStore) throw new Error(`No active dark store found for Warehouse #${warehouseID}`);

      let resolvedAddressId = addressID || 0;
      const hasClientCoords = Number.isFinite(Number(lat)) && Number.isFinite(Number(lng));
      if (!resolvedAddressId) {
        const defaultAddr = await prisma.customerAddresses.findFirst({
          where: { CustomerID: customerID },
          orderBy: [{ IsDefault: 'desc' }, { AddressID: 'asc' }]
        });
        const coordsMatchDefault =
          defaultAddr &&
          hasClientCoords &&
          Math.abs(Number(defaultAddr.Lat) - Number(lat)) < 0.0005 &&
          Math.abs(Number(defaultAddr.Long) - Number(lng)) < 0.0005;

        if (defaultAddr && (!hasClientCoords || coordsMatchDefault)) {
          resolvedAddressId = defaultAddr.AddressID;
        } else {
          const createdAddr = await prisma.customerAddresses.create({
            data: {
              CustomerID: customerID,
              Label: hasClientCoords ? 'Live Delivery Location' : 'Checkout Address',
              AddressLine1: deliveryAddress || (hasClientCoords ? `GPS (${Number(lat).toFixed(5)}, ${Number(lng).toFixed(5)})` : 'Chanchalguda, Hyderabad'),
              Area: hasClientCoords ? 'Mobile GPS' : 'Chanchalguda',
              City: 'Hyderabad',
              Lat: hasClientCoords ? Number(lat) : (defaultAddr ? defaultAddr.Lat : 17.389),
              Long: hasClientCoords ? Number(lng) : (defaultAddr ? defaultAddr.Long : 78.462),
              IsDefault: !defaultAddr
            }
          });
          resolvedAddressId = createdAddr.AddressID;
        }
      }

      const finalAmount = Number(Math.max(1, validation.grandTotal - couponDiscount).toFixed(2));
      const deliveryCode = generateDeliveryCode();

      const order = await prisma.orders.create({
        data: {
          CustomerID: customerID,
          StoreID: floorStore.StoreID,
          AddressID: resolvedAddressId,
          TotalMRP: String(validation.mrpTotal),
          TotalDiscount: Number((validation.savings + couponDiscount).toFixed(2)),
          CouponID: couponId,
          Tax: validation.tax,
          DeliveryFee: validation.deliveryFee,
          FinalAmount: finalAmount,
          Status: 'PENDING_PAYMENT',
          PaymentStatus: 'PENDING',
          PaymentMethod: 'UPI',
          DeliveryTimeEstimate: '10 mins',
          DeliveryCode: deliveryCode
        }
      });

      for (const item of validation.items) {
        await prisma.orderItems.create({
          data: {
            OrderID: order.OrderID,
            VariantID: item.variantID,
            Qty: item.approvedQty,
            Price: item.price,
            Tax: Number((item.lineTotal * 0.05).toFixed(2)),
            Subtotal: String(item.lineTotal),
            Status: 'PENDING'
          }
        });
      }

      return {
        orderID: order.OrderID,
        orderNo: `ALIF-${String(order.OrderID).padStart(5, '0')}`,
        finalAmount,
        status: order.Status,
        deliveryCode: null
      };
    },

    initiatePaymentLock: async (_, { orderID, paymentMethod }, { prisma }) => {
      const order = await prisma.orders.findUnique({ where: { OrderID: orderID } });
      if (!order) throw new Error('Order not found');

      const store = await prisma.stores.findUnique({ where: { StoreID: order.StoreID } });
      const warehouseID = store ? store.WarehouseID : 1;
      const orderItems = await prisma.orderItems.findMany({ where: { OrderID: orderID } });

      const lockRes = await redisService.acquireOrderStockLocks(
        orderID,
        warehouseID,
        orderItems.map((i) => ({ variantId: i.VariantID, qty: i.Qty || 1 })),
        prisma
      );

      if (!lockRes.ok) {
        throw new Error(lockRes.error);
      }

      if (paymentMethod === 'WALLET') {
        const wallet = await getOrCreateWallet(order.CustomerID, prisma);
        if (wallet.balance < (order.FinalAmount || 0)) {
          throw new Error(`Insufficient AlifMart Wallet balance (₹${wallet.balance} available, ₹${order.FinalAmount} required)`);
        }
      }

      await prisma.orders.update({
        where: { OrderID: orderID },
        data: { PaymentMethod: paymentMethod }
      });

      const payment = await prisma.payments.create({
        data: {
          OrderID: orderID,
          TransactionID: Math.floor(100000 + Math.random() * 900000),
          Gateway: 'AlifPay',
          Method: paymentMethod,
          Amount: order.FinalAmount,
          Status: 'INITIATED',
          Time: new Date()
        }
      });

      return {
        orderID,
        paymentID: payment.PaymentID,
        lockTtlSeconds: lockRes.ttlSeconds,
        expiresAt: lockRes.expiresAt,
        amount: Number(order.FinalAmount || 0),
        paymentMethod
      };
    },

    confirmPayment: async (_, { orderID, paymentID, status = 'SUCCESS' }, { prisma }) => {
      const order = await prisma.orders.findUnique({ where: { OrderID: orderID } });
      if (!order) throw new Error('Order not found');

      const payment = await prisma.payments.findUnique({ where: { PaymentID: paymentID } });
      if (!payment || payment.OrderID !== orderID) throw new Error('Payment record not found');

      if (order.PaymentStatus === 'PAID' && order.Status !== 'PENDING_PAYMENT') {
        return {
          success: true,
          orderID,
          paymentID,
          status: order.Status,
          paymentStatus: order.PaymentStatus,
          deliveryCode: getVisibleDeliveryCode(order),
          message: 'Payment already confirmed',
          kafkaPublished: true
        };
      }

      const store = await prisma.stores.findUnique({ where: { StoreID: order.StoreID } });
      const warehouseID = store ? store.WarehouseID : 1;
      const wh = await prisma.warehouses.findUnique({ where: { WarehouseID: warehouseID } });
      const address = order.AddressID
        ? await prisma.customerAddresses.findUnique({ where: { AddressID: order.AddressID } })
        : null;
      const orderItems = await prisma.orderItems.findMany({ where: { OrderID: orderID } });

      if (status !== 'SUCCESS') {
        await prisma.payments.update({
          where: { PaymentID: paymentID },
          data: { Status: 'FAILED', ErrorMessage: 'Payment declined by user' }
        });
        await redisService.releaseOrderStockLocks(
          orderID,
          warehouseID,
          orderItems.map((i) => i.VariantID)
        );
        return {
          success: false,
          orderID,
          paymentID,
          status: 'PAYMENT_FAILED',
          paymentStatus: 'FAILED',
          deliveryCode: null,
          message: 'Payment failed; stock reservation released.',
          kafkaPublished: false
        };
      }

      const deliveryCode = order.DeliveryCode || generateDeliveryCode();

      // Atomic stock deduction + optional wallet debit + order status update in PostgreSQL
      await prisma.$transaction(async (tx) => {
        const whStores = await tx.stores.findMany({
          where: { WarehouseID: warehouseID, Status: { in: ['Active', 'active', 'ACTIVE'] } }
        });
        const sellableIds = whStores.filter(redisService.isSellableStore).map((s) => s.StoreID);

        for (const item of orderItems) {
          const variant = await tx.variants.findUnique({ where: { VariantID: item.VariantID } });
          if (!variant) {
            throw new Error(`Variant #${item.VariantID} not found`);
          }
          const qtyToDeduct = item.Qty || 1;
          const deduction = await deductWarehousePoolStock(tx, {
            variant,
            qty: qtyToDeduct,
            sellableStoreIds: sellableIds
          });

          await tx.stockMovements.create({
            data: {
              VariantID: item.VariantID,
              FromStoreID: deduction.storeId || sellableIds[0] || order.StoreID,
              ToStoreID: 0,
              FromShelf: 'STORE',
              ToShelf: 'CUSTOMER',
              Qty: qtyToDeduct,
              Type: 'SALE',
              Status: 'COMPLETED',
              Date: new Date(),
              CreatedBy: order.CustomerID,
              CreatedByName: 'AlifShop Customer',
              Reason: `AlifShop Order #ALIF-${String(orderID).padStart(5, '0')}: -${qtyToDeduct} ${variant.Unit || 'PCS'} (-${deduction.baseDeducted} ${deduction.baseUnit})`
            }
          });

          await tx.orderItems.update({
            where: { OrderItemID: item.OrderItemID },
            data: { Status: 'ORDERED' }
          });
        }

        if (order.PaymentMethod === 'WALLET') {
          const wallet = await tx.customerWallets.findUnique({ where: { CustomerID: order.CustomerID } });
          if (!wallet || wallet.Balance < (order.FinalAmount || 0)) {
            throw new Error('Insufficient wallet balance');
          }
          const newBal = Number((wallet.Balance - (order.FinalAmount || 0)).toFixed(2));
          await tx.customerWallets.update({
            where: { WalletID: wallet.WalletID },
            data: { Balance: newBal }
          });
          await tx.customerWalletLedger.create({
            data: {
              WalletID: wallet.WalletID,
              CustomerID: order.CustomerID,
              Type: 'DEBIT',
              Amount: order.FinalAmount || 0,
              BalanceAfter: newBal,
              Description: `Order #ALIF-${String(orderID).padStart(5, '0')}`,
              ReferenceID: `ORD-${orderID}`
            }
          });
        }

        await tx.payments.update({
          where: { PaymentID: paymentID },
          data: { Status: 'PAID', Time: new Date() }
        });

        await tx.orders.update({
          where: { OrderID: orderID },
          data: {
            Status: 'PLACED',
            PaymentStatus: order.PaymentMethod === 'COD' ? 'COD_CONFIRMED' : 'PAID',
            DeliveryCode: deliveryCode
          }
        });

        await tx.orderStatusHistory.create({
          data: {
            OrderID: orderID,
            Status: 'PLACED',
            Location: wh ? wh.Name : 'Dark Store #1',
            Comment: `Payment verified via ${order.PaymentMethod}; 10-min dispatch initiated`,
            Timestamp: new Date()
          }
        });
      });

      // Release 5-min Redis locks & refresh live warehouse stock cache
      await redisService.releaseOrderStockLocks(
        orderID,
        warehouseID,
        orderItems.map((i) => i.VariantID)
      );
      await redisService.invalidateWarehouseStock(warehouseID);

      // Automatically assign a free/online/logged-in Picker to this order in WMS
      const assignResult = await orderAssigner.autoAssignPickerForOrder(prisma, orderID).catch((err) => {
        console.warn('⚠️ Auto-assign picker warning:', err.message);
        return { assigned: false, mode: 'AUTO', status: 'PLACED' };
      });
      const finalOrderStatus = assignResult.status || 'PLACED';

      // Publish initial Kafka ORDER_PLACED / PICKING event
      await kafkaTracker.publishOrderStatusEvent({
        orderId: orderID,
        warehouseId: warehouseID,
        warehouseName: wh ? wh.Name : 'Chanchalguda Dark Store',
        warehouseLat: wh ? wh.Lat : 17.3841,
        warehouseLng: wh ? wh.Long : 78.4564,
        customerLat: address ? address.Lat : 17.389,
        customerLng: address ? address.Long : 78.462,
        customerAddress: address ? `${address.AddressLine1}, ${address.Area || address.City}` : 'Chanchalguda, Hyderabad',
        deliveryCode: finalOrderStatus === 'DELIVERED' ? null : deliveryCode,
        stage: finalOrderStatus,
        stageIndex: assignResult.assigned ? 1 : 0,
        statusLabel: assignResult.assigned ? 'Picker Assigned in WMS' : 'Order Placed',
        countdownSeconds: 600,
        note: assignResult.assigned
          ? `Auto-assigned to Picker ${assignResult.picker.name}`
          : 'Order placed and awaiting free picker'
      });

      return {
        success: true,
        orderID,
        paymentID,
        status: finalOrderStatus,
        paymentStatus: order.PaymentMethod === 'COD' ? 'COD_CONFIRMED' : 'PAID',
        deliveryCode: finalOrderStatus === 'DELIVERED' ? null : deliveryCode,
        message: assignResult.assigned
          ? `Order confirmed! Auto-assigned to picker ${assignResult.picker.name}.`
          : 'Order confirmed! Waiting for free picker in WMS.',
        kafkaPublished: true
      };
    },

    repeatOrder: async (_, { orderID, warehouseID }, { prisma }) => {
      const orderItems = await prisma.orderItems.findMany({ where: { OrderID: orderID } });
      if (orderItems.length === 0) throw new Error('Order items not found');

      const validation = await validateItemsAgainstWarehouse(
        orderItems.map((oi) => ({
          productID: 0,
          variantID: oi.VariantID,
          qty: oi.Qty || 1
        })),
        warehouseID,
        prisma
      );

      const availableItems = validation.items.filter((i) => i.approvedQty > 0);
      const unavailableNames = validation.items.filter((i) => i.approvedQty === 0).map((i) => i.name);

      return {
        items: availableItems,
        unavailableNames,
        addedCount: availableItems.reduce((s, i) => s + i.approvedQty, 0)
      };
    },

    submitReplacement: async (_, { orderID, orderItemID, customerID, warehouseID, reason, photoBase64, photoUrl }, { prisma }) => {
      const orderItem = await prisma.orderItems.findUnique({ where: { OrderItemID: orderItemID } });
      if (!orderItem || orderItem.OrderID !== orderID) throw new Error('Order item not found');

      let finalPhotoUrl = photoUrl || null;
      if (photoBase64) {
        finalPhotoUrl = await minioClient.uploadBase64(
          minioClient.BUCKETS.REPLACEMENTS,
          `order-${orderID}-item-${orderItemID}-${Date.now()}.png`,
          photoBase64
        );
      }

      const liveStockQty = await redisService.getVariantStock(warehouseID, orderItem.VariantID, prisma);
      const recommendedResolution = liveStockQty >= (orderItem.Qty || 1) ? 'INSTANT_REPLACEMENT' : 'WALLET_REFUND';

      const reqRow = await prisma.replacementRequests.create({
        data: {
          OrderID: orderID,
          OrderItemID: orderItemID,
          VariantID: orderItem.VariantID,
          CustomerID: customerID,
          WarehouseID: warehouseID,
          Reason: reason,
          PhotoProofURL: finalPhotoUrl,
          ResolutionType: recommendedResolution,
          Status: 'PENDING'
        }
      });

      return {
        replacementID: reqRow.ReplacementID,
        photoProofUrl: finalPhotoUrl,
        liveStockQty,
        recommendedResolution
      };
    },

    confirmReplacementResolution: async (_, { replacementID, resolutionType }, { prisma }) => {
      const reqRow = await prisma.replacementRequests.findUnique({ where: { ReplacementID: replacementID } });
      if (!reqRow) throw new Error('Replacement request not found');

      const orderItem = await prisma.orderItems.findUnique({ where: { OrderItemID: reqRow.OrderItemID } });
      const origOrder = await prisma.orders.findUnique({ where: { OrderID: reqRow.OrderID } });
      const refundAmount = Number(((orderItem ? orderItem.Price : 0) * (orderItem ? orderItem.Qty || 1 : 1)).toFixed(2));

      if (resolutionType === 'INSTANT_REPLACEMENT') {
        const liveStock = await redisService.getVariantStock(reqRow.WarehouseID, reqRow.VariantID, prisma);
        const qtyNeeded = orderItem ? orderItem.Qty || 1 : 1;
        if (liveStock < qtyNeeded) {
          throw new Error('Stock ran out in your dark store; please choose Wallet Refund instead.');
        }

        const wh = await prisma.warehouses.findUnique({ where: { WarehouseID: reqRow.WarehouseID } });
        const whStores = await prisma.stores.findMany({
          where: { WarehouseID: reqRow.WarehouseID, Status: { in: ['Active', 'active', 'ACTIVE'] } }
        });
        const sellableIds = whStores.filter(redisService.isSellableStore).map((s) => s.StoreID);

        const repOrder = await prisma.$transaction(async (tx) => {
          const repVariant = await tx.variants.findUnique({ where: { VariantID: reqRow.VariantID } });
          if (!repVariant) throw new Error('Variant not found for replacement');
          await deductWarehousePoolStock(tx, {
            variant: repVariant,
            qty: qtyNeeded,
            sellableStoreIds: sellableIds
          });

          const created = await tx.orders.create({
            data: {
              CustomerID: reqRow.CustomerID,
              StoreID: origOrder ? origOrder.StoreID : sellableIds[0],
              AddressID: origOrder ? origOrder.AddressID : 1,
              TotalMRP: '0',
              TotalDiscount: refundAmount,
              CouponID: 0,
              Tax: 0,
              DeliveryFee: 0,
              FinalAmount: 0,
              Status: 'PLACED',
              OrderType: 'REPLACEMENT',
              PaymentStatus: 'ZERO_COST_REPLACEMENT',
              PaymentMethod: 'REPLACEMENT',
              DeliveryTimeEstimate: '10 mins',
              DeliveryCode: generateDeliveryCode(),
              Notes: `Replacement for Order #ALIF-${String(reqRow.OrderID).padStart(5, '0')}`
            }
          });

          await tx.orderItems.create({
            data: {
              OrderID: created.OrderID,
              VariantID: reqRow.VariantID,
              Qty: qtyNeeded,
              Price: 0,
              Tax: 0,
              Subtotal: '0',
              Status: 'REPLACEMENT'
            }
          });

          await tx.replacementRequests.update({
            where: { ReplacementID: replacementID },
            data: {
              ResolutionType: 'INSTANT_REPLACEMENT',
              ReplacementOrderID: created.OrderID,
              Status: 'DISPATCHED'
            }
          });

          return created;
        });

        await redisService.invalidateWarehouseStock(reqRow.WarehouseID);

        const address = origOrder && origOrder.AddressID
          ? await prisma.customerAddresses.findUnique({ where: { AddressID: origOrder.AddressID } })
          : null;

        const repAssign = await orderAssigner.autoAssignPickerForOrder(prisma, repOrder.OrderID).catch(() => ({
          assigned: false,
          status: 'PLACED'
        }));

        await kafkaTracker.publishOrderStatusEvent({
          orderId: repOrder.OrderID,
          warehouseId: reqRow.WarehouseID,
          warehouseName: wh ? wh.Name : 'Chanchalguda Dark Store',
          warehouseLat: wh ? wh.Lat : 17.3841,
          warehouseLng: wh ? wh.Long : 78.4564,
          customerLat: address ? address.Lat : 17.389,
          customerLng: address ? address.Long : 78.462,
          customerAddress: address ? `${address.AddressLine1}, ${address.Area || address.City}` : 'Chanchalguda, Hyderabad',
          deliveryCode: repOrder.DeliveryCode,
          stage: repAssign.status || 'PLACED',
          stageIndex: repAssign.assigned ? 1 : 0,
          statusLabel: repAssign.assigned ? 'Replacement Picker Assigned' : 'Replacement Order Placed',
          countdownSeconds: 600,
          note: `Replacement order #ALIF-${String(repOrder.OrderID).padStart(5, '0')} created`
        });

        return {
          replacementID,
          resolutionType: 'INSTANT_REPLACEMENT',
          replacementOrderID: repOrder.OrderID,
          refundAmount: 0,
          walletBalance: null,
          status: repAssign.status || 'DISPATCHED',
          message: `Zero-cost replacement order #ALIF-${String(repOrder.OrderID).padStart(5, '0')} created & sent to WMS!`
        };
      }

      // WALLET_REFUND
      let wallet = await prisma.customerWallets.findUnique({ where: { CustomerID: reqRow.CustomerID } });
      if (!wallet) {
        wallet = await prisma.customerWallets.create({
          data: { CustomerID: reqRow.CustomerID, Balance: 0, Currency: 'INR' }
        });
      }
      const newBalance = Number(((wallet.Balance || 0) + refundAmount).toFixed(2));
      await prisma.customerWallets.update({
        where: { WalletID: wallet.WalletID },
        data: { Balance: newBalance }
      });
      await prisma.customerWalletLedger.create({
        data: {
          WalletID: wallet.WalletID,
          CustomerID: reqRow.CustomerID,
          Type: 'REFUND',
          Amount: refundAmount,
          BalanceAfter: newBalance,
          Description: `Instant replacement refund for Order #ALIF-${String(reqRow.OrderID).padStart(5, '0')}`,
          ReferenceID: `REP-${replacementID}`
        }
      });
      await prisma.replacementRequests.update({
        where: { ReplacementID: replacementID },
        data: {
          ResolutionType: 'WALLET_REFUND',
          RefundAmount: refundAmount,
          Status: 'REFUNDED'
        }
      });

      return {
        replacementID,
        resolutionType: 'WALLET_REFUND',
        replacementOrderID: null,
        refundAmount,
        walletBalance: newBalance,
        status: 'REFUNDED',
        message: `₹${refundAmount} credited instantly to your AlifMart Wallet.`
      };
    },

    submitOrderReturn: async (_, { orderID, customerID, reason, resolutionType = 'WALLET_REFUND', items = [] }, { prisma }) => {
      const order = await prisma.orders.findUnique({ where: { OrderID: orderID } });
      if (!order) throw new Error('Order not found');

      const orderItems = await prisma.orderItems.findMany({ where: { OrderID: orderID } });
      const chosen = (items && items.length > 0)
        ? items
        : orderItems.map((oi) => ({ orderItemID: oi.OrderItemID, qty: oi.Qty || 1, reason }));

      let totalRefundAmount = 0;
      for (const it of chosen) {
        const oi = orderItems.find((x) => x.OrderItemID === Number(it.orderItemID));
        if (oi) {
          const qty = Math.min(Number(it.qty || 1), oi.Qty || 1);
          totalRefundAmount += Number(oi.Price || 0) * qty;
        }
      }

      const pickupCode = generateDeliveryCode();
      const createdReturn = await prisma.orderReturns.create({
        data: {
          OrderID: order.OrderID,
          CustomerID: customerID || order.CustomerID,
          StoreID: order.StoreID,
          Reason: reason || 'Customer Return Request',
          ResolutionType: resolutionType || 'WALLET_REFUND',
          TotalRefundAmount: Number(totalRefundAmount.toFixed(2)),
          Status: 'PENDING',
          PickupCode: pickupCode,
          AssignmentMode: 'AUTO'
        }
      });

      for (const it of chosen) {
        const oi = orderItems.find((x) => x.OrderItemID === Number(it.orderItemID));
        if (!oi) continue;
        const variant = await prisma.variants.findUnique({ where: { VariantID: oi.VariantID } }).catch(() => null);
        await prisma.orderReturnItems.create({
          data: {
            ReturnID: createdReturn.ReturnID,
            OrderItemID: oi.OrderItemID,
            Qty: Math.min(Number(it.qty || 1), oi.Qty || 1),
            Price: Number(oi.Price || 0),
            Reason: it.reason || reason || 'Customer Return',
            ShelfID: variant?.ShelfID || 1
          }
        });
      }

      const assignRes = await orderAssigner.autoAssignReturnActors(prisma, createdReturn.ReturnID).catch(() => ({
        assigned: false
      }));
      const finalStatus = assignRes.returnRecord?.Status || 'PENDING';

      await prisma.orderStatusHistory.create({
        data: {
          OrderID: order.OrderID,
          Status: 'RETURN_REQUESTED',
          Location: `Store #${order.StoreID}`,
          Comment: `Customer Return RET-${String(createdReturn.ReturnID).padStart(5, '0')} initiated (Pickup Code: ${pickupCode})`,
          Timestamp: new Date()
        }
      });

      return {
        returnID: createdReturn.ReturnID,
        returnNo: `RET-${String(createdReturn.ReturnID).padStart(5, '0')}`,
        status: finalStatus,
        pickupCode,
        totalRefundAmount: Number(totalRefundAmount.toFixed(2)),
        message: assignRes.rider
          ? `Return RET-${String(createdReturn.ReturnID).padStart(5, '0')} scheduled! Rider ${assignRes.rider} assigned for pickup.`
          : `Return RET-${String(createdReturn.ReturnID).padStart(5, '0')} created! Awaiting rider pickup assignment.`
      };
    }
  }
};

module.exports = resolvers;
