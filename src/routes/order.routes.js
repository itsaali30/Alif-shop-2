const express = require('express');
const router = express.Router();
const prisma = require('../config/db');
const { emitRiderEvent } = require('../config/kafka');
const orderAssigner = require('../services/orderAssigner');

// POST /api/orders - Place a new customer order
router.post('/', async (req, res) => {
  try {
    const {
      customerId = 1,
      storeId = 1,
      addressId = 1,
      deliveryAddress,
      customerName,
      customerPhone,
      items,
      totalAmount,
      totalMRP,
      totalDiscount,
      deliveryFee = 25,
      tax = 12,
      paymentMethod = 'COD'
    } = req.body;

    if (!items || items.length === 0) {
      return res.status(400).json({ error: 'Cart is empty' });
    }

    const otp = String(Math.floor(1000 + Math.random() * 9000));
    let createdOrder = null;

    if (prisma && prisma.orders) {
      try {
        createdOrder = await prisma.orders.create({
          data: {
            CustomerID: parseInt(customerId, 10),
            StoreID: parseInt(storeId, 10),
            AddressID: parseInt(addressId, 10),
            TotalMRP: String(totalMRP || totalAmount),
            TotalDiscount: parseFloat(totalDiscount || 0),
            CouponID: 0,
            Tax: parseFloat(tax),
            DeliveryFee: parseFloat(deliveryFee),
            FinalAmount: parseFloat(totalAmount),
            Status: 'PLACED',
            OrderType: 'NORMAL',
            PaymentStatus: paymentMethod === 'COD' ? 'COD_CONFIRMED' : 'PAID',
            PaymentMethod: paymentMethod,
            DeliveryTimeEstimate: '10-15 mins',
            DeliveryCode: otp
          }
        });

        if (createdOrder && prisma.orderItems) {
          for (const it of items) {
            await prisma.orderItems.create({
              data: {
                OrderID: createdOrder.OrderID,
                VariantID: it.variantId || 1,
                Qty: it.quantity || 1,
                Price: parseFloat(it.price || 0),
                Tax: 0,
                Subtotal: String((it.price || 0) * (it.quantity || 1)),
                Status: 'ORDERED'
              }
            });
          }
        }
      } catch (dbErr) {
        console.warn('Prisma order creation warning:', dbErr.message);
      }
    }

    const orderId = createdOrder ? createdOrder.OrderID : Math.floor(1000 + Math.random() * 9000);
    const orderNo = `ALIF-${String(orderId).padStart(5, '0')}`;

    let assignRes = { assigned: false, status: 'PLACED' };
    if (createdOrder) {
      assignRes = await orderAssigner.autoAssignPickerForOrder(prisma, createdOrder.OrderID).catch(() => ({
        assigned: false,
        status: 'PLACED'
      }));
    }

    const finalStatus = assignRes.status || 'PLACED';

    const orderPayload = {
      orderId,
      orderNo,
      storeId,
      customerName: customerName || 'Valued Customer',
      customerPhone: customerPhone || '9876543210',
      deliveryAddress: deliveryAddress || 'Chavni, Dabeerpura, Hyderabad',
      itemsCount: items.reduce((acc, cur) => acc + (cur.quantity || 1), 0),
      items: items.map((i) => ({ name: i.name, qty: i.quantity, price: i.price })),
      totalAmount,
      paymentMethod,
      otp,
      deliveryCode: otp,
      status: finalStatus,
      picker: assignRes.picker || null,
      estimatedMinutes: 12,
      createdAt: new Date().toISOString()
    };

    emitRiderEvent('order.created', orderPayload);

    res.json({
      success: true,
      message: assignRes.assigned
        ? `Order placed & auto-assigned to picker ${assignRes.picker.name}!`
        : 'Order placed successfully! Waiting for picker assignment.',
      order: orderPayload
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// GET /api/orders/:id/live - Live order status + deliveryCode + rider/picker from PostgreSQL
router.get('/:id/live', async (req, res) => {
  try {
    const orderId = parseInt(req.params.id, 10);
    if (!Number.isFinite(orderId)) return res.status(400).json({ error: 'Invalid order ID' });

    const ord = await prisma.orders.findUnique({ where: { OrderID: orderId } });
    if (!ord) return res.status(404).json({ error: 'Order not found' });

    const stUpper = String(ord.Status || 'PLACED').toUpperCase();
    const deliveryCode = ['DELIVERED', 'CANCELLED', 'RETURNED', 'PENDING_PAYMENT', 'PAYMENT_FAILED'].includes(stUpper)
      ? null
      : (ord.DeliveryCode || null);

    let rider = null;
    if (ord.RiderID) {
      const rRow = await prisma.riders.findUnique({ where: { RiderID: ord.RiderID } }).catch(() => null);
      const rUser = rRow ? await prisma.users.findUnique({ where: { UserID: rRow.UserID } }).catch(() => null) : null;
      if (rRow) {
        rider = {
          riderId: rRow.RiderID,
          name: rUser ? `${rUser.UserNameFirst} ${rUser.UserNameLast || ''}`.trim() : `Rider #${rRow.RiderID}`,
          phone: rUser?.Mobile || '+91 98490 11223',
          bikePlate: rRow.LicenseNo || rRow.VehicleType || 'Two-Wheeler',
          rating: rRow.Rating || 4.9
        };
      }
    }

    let picker = null;
    if (ord.PickerUserID) {
      const pUser = await prisma.users.findUnique({ where: { UserID: ord.PickerUserID } }).catch(() => null);
      if (pUser) {
        picker = {
          userId: pUser.UserID,
          name: `${pUser.UserNameFirst} ${pUser.UserNameLast || ''}`.trim()
        };
      }
    }

    const history = await prisma.orderStatusHistory.findMany({
      where: { OrderID: orderId },
      orderBy: { HistoryID: 'desc' },
      take: 15
    });

    res.json({
      success: true,
      orderId: ord.OrderID,
      orderNo: `ALIF-${String(ord.OrderID).padStart(5, '0')}`,
      orderType: ord.OrderType || 'NORMAL',
      status: ord.Status || 'PLACED',
      deliveryCode,
      dispatchBinId: ord.DispatchBinID || null,
      picker,
      rider,
      history: history.map((h) => ({
        stage: h.Status,
        note: h.Comment || h.Location,
        timestamp: h.Timestamp
      }))
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// GET /api/orders/customer/:id - Past orders
router.get('/customer/:id', async (req, res) => {
  try {
    const customerId = parseInt(req.params.id, 10);
    let orders = [];

    if (prisma && prisma.orders) {
      try {
        orders = await prisma.orders.findMany({
          where: { CustomerID: customerId },
          orderBy: { CreatedAt: 'desc' },
          take: 20
        });
      } catch (e) {}
    }

    const sanitized = (orders || []).map((o) => {
      const st = String(o.Status || '').toUpperCase();
      return {
        ...o,
        DeliveryCode: ['DELIVERED', 'CANCELLED', 'RETURNED', 'PENDING_PAYMENT', 'PAYMENT_FAILED'].includes(st)
          ? null
          : o.DeliveryCode
      };
    });

    res.json({ success: true, orders: sanitized });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

module.exports = router;
