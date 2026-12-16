const Redis = require('ioredis');
const { getVariantUom } = require('./uomStock');

const REDIS_URL = process.env.REDIS_URL || 'redis://localhost:6379';
const DEFAULT_RADIUS_KM = 3.1;
const MAX_RADIUS_KM = DEFAULT_RADIUS_KM;
const LOCK_TTL_SECONDS = 300; // 5-minute checkout lock

function getWarehouseRadiusKm(wh, overrideRadiusKm = null) {
  if (overrideRadiusKm != null && Number.isFinite(Number(overrideRadiusKm)) && Number(overrideRadiusKm) > 0) {
    return Number(overrideRadiusKm);
  }
  const r = Number(wh && wh.RadiusKm);
  return Number.isFinite(r) && r > 0 ? r : DEFAULT_RADIUS_KM;
}

const GEO_KEY = 'alifmart:warehouses:geo';
const memoryFallback = {
  geo: new Map(),
  kv: new Map(),
  hashes: new Map()
};

let redis = null;
let redisReady = false;

try {
  redis = new Redis(REDIS_URL, {
    maxRetriesPerRequest: 2,
    retryStrategy(times) {
      return Math.min(times * 300, 3000);
    }
  });

  redis.on('ready', () => {
    redisReady = true;
    console.log('✅ Redis ready (GEO 3.1km, live stock_qty, 5m locks, Vuex session cart)');
  });

  redis.on('error', (err) => {
    redisReady = false;
    console.warn('⚠️ Redis warning (memory fallback active):', err.message);
  });
} catch (err) {
  console.warn('⚠️ Redis init failed:', err.message);
}

function haversineKm(lat1, lon1, lat2, lon2) {
  const toRad = (deg) => (deg * Math.PI) / 180;
  const R = 6371;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) *
    Math.sin(dLon / 2) * Math.sin(dLon / 2);
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

async function syncWarehousesGeo(prisma) {
  const warehouses = await prisma.warehouses.findMany({
    where: {
      Status: { in: ['Active', 'active', 'ACTIVE'] }
    }
  });

  if (redis && redisReady) {
    try {
      await redis.del(GEO_KEY);
      for (const wh of warehouses) {
        if (wh.Lat != null && wh.Long != null) {
          await redis.geoadd(GEO_KEY, wh.Long, wh.Lat, String(wh.WarehouseID));
          await redis.set(`alifmart:warehouse:${wh.WarehouseID}`, JSON.stringify(wh), 'EX', 3600);
        }
      }
    } catch (err) {
      console.warn('⚠️ Redis GEOADD sync error:', err.message);
    }
  }

  memoryFallback.geo.clear();
  for (const wh of warehouses) {
    if (wh.Lat != null && wh.Long != null) {
      memoryFallback.geo.set(String(wh.WarehouseID), wh);
    }
  }

  return warehouses;
}

async function findNearestWarehouseWithinRadius(lat, lng, prisma, overrideRadiusKm = null) {
  const parsedLat = Number(lat);
  const parsedLng = Number(lng);
  const fallbackRadius = getWarehouseRadiusKm(null, overrideRadiusKm);
  if (!Number.isFinite(parsedLat) || !Number.isFinite(parsedLng)) {
    return { serviceable: false, warehouse: null, distanceKm: null, radiusKm: fallbackRadius };
  }

  const warehouses = await syncWarehousesGeo(prisma);
  const whById = new Map(warehouses.map((w) => [String(w.WarehouseID), w]));
  const maxConfiguredRadius = warehouses.reduce(
    (max, w) => Math.max(max, getWarehouseRadiusKm(w, overrideRadiusKm)),
    fallbackRadius
  );

  if (redis && redisReady) {
    try {
      // Search up to the largest configured warehouse radius, sorted nearest-first
      const results = await redis.georadius(
        GEO_KEY,
        parsedLng,
        parsedLat,
        maxConfiguredRadius,
        'km',
        'WITHDIST',
        'WITHCOORD',
        'ASC'
      );

      if (results && results.length > 0) {
        for (const [memberId, distStr] of results) {
          const distanceKm = parseFloat(parseFloat(distStr).toFixed(2));
          let warehouse = whById.get(String(memberId)) || null;
          if (!warehouse) {
            const whJson = await redis.get(`alifmart:warehouse:${memberId}`);
            warehouse = whJson ? JSON.parse(whJson) : null;
          }
          if (!warehouse) {
            warehouse = await prisma.warehouses.findUnique({
              where: { WarehouseID: parseInt(memberId, 10) }
            });
          }
          if (warehouse) {
            const whRadius = getWarehouseRadiusKm(warehouse, overrideRadiusKm);
            if (distanceKm <= whRadius) {
              return {
                serviceable: true,
                warehouse,
                distanceKm,
                radiusKm: whRadius
              };
            }
          }
        }
      }

      // Not within any warehouse's configured radius: find closest overall for helpful UI info
      const anyNearest = await redis.georadius(
        GEO_KEY,
        parsedLng,
        parsedLat,
        1000,
        'km',
        'WITHDIST',
        'ASC',
        'COUNT',
        1
      );
      if (anyNearest && anyNearest.length > 0) {
        const nearestId = String(anyNearest[0][0]);
        const nearestDist = parseFloat(parseFloat(anyNearest[0][1]).toFixed(2));
        const nearestWh = whById.get(nearestId) || null;
        return {
          serviceable: false,
          warehouse: null,
          distanceKm: nearestDist,
          radiusKm: getWarehouseRadiusKm(nearestWh, overrideRadiusKm)
        };
      }
      return {
        serviceable: false,
        warehouse: null,
        distanceKm: null,
        radiusKm: fallbackRadius
      };
    } catch (err) {
      console.warn('⚠️ Redis GEORADIUS error, falling back to Haversine:', err.message);
    }
  }

  // Fallback Haversine
  const candidates = [];
  for (const wh of memoryFallback.geo.values()) {
    const d = haversineKm(parsedLat, parsedLng, wh.Lat, wh.Long);
    candidates.push({ wh, d });
  }
  candidates.sort((a, b) => a.d - b.d);

  for (const { wh, d } of candidates) {
    const whRadius = getWarehouseRadiusKm(wh, overrideRadiusKm);
    if (d <= whRadius) {
      return {
        serviceable: true,
        warehouse: wh,
        distanceKm: parseFloat(d.toFixed(2)),
        radiusKm: whRadius
      };
    }
  }

  const closest = candidates[0] || null;
  return {
    serviceable: false,
    warehouse: null,
    distanceKm: closest ? parseFloat(closest.d.toFixed(2)) : null,
    radiusKm: getWarehouseRadiusKm(closest ? closest.wh : null, overrideRadiusKm)
  };
}

function isSellableStore(store) {
  const name = (store.StoreName || '').toLowerCase();
  const type = (store.Type || '').toLowerCase();
  const blocked = ['expired', 'damange', 'damage', 'return', 'dispatch'];
  return !blocked.some((b) => name.includes(b) || type.includes(b));
}

async function computeWarehouseBaseAndVariantStock(warehouseID, prisma) {
  const whId = parseInt(warehouseID, 10);
  const stores = await prisma.stores.findMany({
    where: {
      WarehouseID: whId,
      Status: { in: ['Active', 'active', 'ACTIVE'] }
    }
  });
  const sellableStoreIds = stores.filter(isSellableStore).map((s) => s.StoreID);
  if (sellableStoreIds.length === 0) return { stockMap: {}, basePoolMap: {}, variants: [] };

  const [stocks, variants] = await Promise.all([
    prisma.stocks.findMany({ where: { StoreID: { in: sellableStoreIds } } }),
    prisma.variants.findMany()
  ]);

  const varById = new Map(variants.map((v) => [v.VariantID, v]));
  const shelfPoolMap = new Map();

  for (const s of stocks) {
    const v = varById.get(s.VariantID);
    if (!v) continue;
    const { baseUnit, conversionFactor } = getVariantUom(v);
    const baseAvail = s.BaseAvailableQty !== null && s.BaseAvailableQty !== undefined
      ? Math.max(0, Number(s.BaseAvailableQty))
      : Math.max(0, Number(s.AvailableQty ?? s.OnHandQty ?? 0)) * conversionFactor;
    const shelfKey = `${s.StoreID}:${s.ShelfID}:${v.ProductID}:${baseUnit}`;
    const prev = shelfPoolMap.get(shelfKey);
    if (!prev || baseAvail > prev.baseAvail) {
      shelfPoolMap.set(shelfKey, {
        productId: v.ProductID,
        baseUnit,
        baseAvail
      });
    }
  }

  const basePoolMap = {};
  for (const entry of shelfPoolMap.values()) {
    const pk = `${entry.productId}:${entry.baseUnit}`;
    basePoolMap[pk] = (basePoolMap[pk] || 0) + entry.baseAvail;
  }

  const stockMap = {};
  for (const v of variants) {
    const { baseUnit, conversionFactor } = getVariantUom(v);
    const totalBase = basePoolMap[`${v.ProductID}:${baseUnit}`] || 0;
    stockMap[String(v.VariantID)] = Math.floor((totalBase + 1e-9) / conversionFactor);
  }

  return { stockMap, basePoolMap, variants };
}

async function computeWarehouseStockFromDB(warehouseID, prisma) {
  const { stockMap } = await computeWarehouseBaseAndVariantStock(warehouseID, prisma);
  return stockMap;
}

async function getActiveReservedByVariant(warehouseID, excludeOrderId = null) {
  const reserved = {};
  if (redis && redisReady) {
    try {
      const pattern = `lock:wh:${warehouseID}:var:*:order:*`;
      const keys = await redis.keys(pattern);
      for (const key of keys) {
        const parts = key.split(':');
        const variantId = parts[4];
        const orderId = parts[6];
        if (excludeOrderId && String(orderId) === String(excludeOrderId)) continue;
        const val = await redis.get(key);
        const qty = parseInt(val || '0', 10);
        if (qty > 0) {
          reserved[variantId] = (reserved[variantId] || 0) + qty;
        }
      }
      return reserved;
    } catch (err) {
      // fall through
    }
  }
  return reserved;
}

async function getWarehouseStockMap(warehouseID, prisma, forceRefresh = false) {
  const whId = parseInt(warehouseID, 10);
  const hashKey = `alifmart:wh:${whId}:stock`;

  let baseMap = null;
  if (!forceRefresh && redis && redisReady) {
    try {
      const cached = await redis.hgetall(hashKey);
      if (cached && Object.keys(cached).length > 0) {
        baseMap = {};
        for (const [k, v] of Object.entries(cached)) {
          baseMap[k] = parseInt(v, 10) || 0;
        }
      }
    } catch (err) {}
  }

  let computed = null;
  if (!baseMap) {
    computed = await computeWarehouseBaseAndVariantStock(whId, prisma);
    baseMap = computed.stockMap;
    if (redis && redisReady && Object.keys(baseMap).length > 0) {
      try {
        const stringMap = {};
        for (const [k, v] of Object.entries(baseMap)) {
          stringMap[k] = String(v);
        }
        await redis.hset(hashKey, stringMap);
        await redis.expire(hashKey, 30);
      } catch (err) {}
    }
    memoryFallback.hashes.set(hashKey, { ...baseMap });
  }

  const reserved = await getActiveReservedByVariant(whId);
  const effectiveMap = { ...baseMap };
  const reservedKeys = Object.keys(reserved);
  if (reservedKeys.length > 0 && prisma) {
    const variants = computed ? computed.variants : await prisma.variants.findMany();
    const varById = new Map(variants.map((v) => [String(v.VariantID), v]));
    const reservedByPool = {};
    for (const [vid, rQty] of Object.entries(reserved)) {
      const v = varById.get(String(vid));
      if (!v) continue;
      const { baseUnit, conversionFactor } = getVariantUom(v);
      const pk = `${v.ProductID}:${baseUnit}`;
      reservedByPool[pk] = (reservedByPool[pk] || 0) + (rQty * conversionFactor);
    }
    for (const v of variants) {
      const { baseUnit, conversionFactor } = getVariantUom(v);
      const pk = `${v.ProductID}:${baseUnit}`;
      const resBase = reservedByPool[pk] || 0;
      if (resBase > 0) {
        const currentAvailBase = (baseMap[String(v.VariantID)] || 0) * conversionFactor;
        effectiveMap[String(v.VariantID)] = Math.max(0, Math.floor((currentAvailBase - resBase + 1e-9) / conversionFactor));
      }
    }
  }
  return effectiveMap;
}

async function getVariantStock(warehouseID, variantID, prisma) {
  const map = await getWarehouseStockMap(warehouseID, prisma);
  return map[String(variantID)] || 0;
}

async function setVariantStock(warehouseID, variantID, qty) {
  const whId = parseInt(warehouseID, 10);
  const hashKey = `alifmart:wh:${whId}:stock`;
  const safeQty = Math.max(0, parseInt(qty, 10) || 0);
  if (redis && redisReady) {
    try {
      await redis.hset(hashKey, String(variantID), String(safeQty));
      await redis.expire(hashKey, 30);
    } catch (err) {}
  }
  const mem = memoryFallback.hashes.get(hashKey) || {};
  mem[String(variantID)] = safeQty;
  memoryFallback.hashes.set(hashKey, mem);
}

async function invalidateWarehouseStock(warehouseID) {
  const hashKey = `alifmart:wh:${parseInt(warehouseID, 10)}:stock`;
  if (redis && redisReady) {
    try {
      await redis.del(hashKey);
    } catch (err) {}
  }
  memoryFallback.hashes.delete(hashKey);
}

async function acquireOrderStockLocks(orderId, warehouseID, items, prisma) {
  const whId = parseInt(warehouseID, 10);
  const { basePoolMap, variants } = await computeWarehouseBaseAndVariantStock(whId, prisma);
  const varById = new Map(variants.map((v) => [Number(v.VariantID), v]));
  const reserved = await getActiveReservedByVariant(whId, orderId);

  const reservedByPool = {};
  for (const [vid, rQty] of Object.entries(reserved)) {
    const v = varById.get(Number(vid));
    if (!v) continue;
    const { baseUnit, conversionFactor } = getVariantUom(v);
    const pk = `${v.ProductID}:${baseUnit}`;
    reservedByPool[pk] = (reservedByPool[pk] || 0) + (rQty * conversionFactor);
  }

  const demandByPool = {};
  for (const item of items) {
    const v = varById.get(Number(item.variantId));
    if (!v) continue;
    const { baseUnit, conversionFactor } = getVariantUom(v);
    const pk = `${v.ProductID}:${baseUnit}`;
    demandByPool[pk] = (demandByPool[pk] || 0) + (Number(item.qty || 1) * conversionFactor);
  }

  const insufficient = [];
  for (const item of items) {
    const v = varById.get(Number(item.variantId));
    if (!v) {
      insufficient.push({ variantId: item.variantId, requested: item.qty, available: 0 });
      continue;
    }
    const { baseUnit, conversionFactor } = getVariantUom(v);
    const pk = `${v.ProductID}:${baseUnit}`;
    const availBase = Math.max(0, (basePoolMap[pk] || 0) - (reservedByPool[pk] || 0));
    const neededBase = demandByPool[pk] || 0;
    if (availBase + 1e-9 < neededBase) {
      insufficient.push({
        variantId: item.variantId,
        requested: item.qty,
        available: Math.floor((availBase + 1e-9) / conversionFactor)
      });
    }
  }

  if (insufficient.length > 0) {
    return {
      ok: false,
      error: 'Insufficient live warehouse stock for one or more items',
      insufficient
    };
  }

  const expiresAt = Date.now() + LOCK_TTL_SECONDS * 1000;
  const acquiredKeys = [];

  if (redis && redisReady) {
    try {
      for (const item of items) {
        const key = `lock:wh:${whId}:var:${item.variantId}:order:${orderId}`;
        // SETNX with 5-min TTL
        const setRes = await redis.set(key, String(item.qty), 'EX', LOCK_TTL_SECONDS, 'NX');
        if (setRes !== 'OK') {
          // If this order already holds the lock, refresh TTL
          await redis.set(key, String(item.qty), 'EX', LOCK_TTL_SECONDS);
        }
        acquiredKeys.push(key);
      }
      await redis.set(
        `lock:order:${orderId}`,
        JSON.stringify({ orderId, warehouseID: whId, items, expiresAt }),
        'EX',
        LOCK_TTL_SECONDS
      );
    } catch (err) {
      console.warn('⚠️ Redis stock lock warning:', err.message);
    }
  } else {
    memoryFallback.kv.set(`lock:order:${orderId}`, JSON.stringify({ orderId, warehouseID: whId, items, expiresAt }));
  }

  return {
    ok: true,
    ttlSeconds: LOCK_TTL_SECONDS,
    expiresAt: new Date(expiresAt).toISOString(),
    lockedKeys: acquiredKeys
  };
}

async function getOrderLockTTL(orderId) {
  if (redis && redisReady) {
    try {
      const ttl = await redis.ttl(`lock:order:${orderId}`);
      return ttl > 0 ? ttl : 0;
    } catch (err) {}
  }
  const raw = memoryFallback.kv.get(`lock:order:${orderId}`);
  if (!raw) return 0;
  const parsed = JSON.parse(raw);
  return Math.max(0, Math.floor((parsed.expiresAt - Date.now()) / 1000));
}

async function releaseOrderStockLocks(orderId, warehouseID, variantIds = []) {
  if (redis && redisReady) {
    try {
      await redis.del(`lock:order:${orderId}`);
      if (variantIds.length > 0) {
        for (const vid of variantIds) {
          await redis.del(`lock:wh:${warehouseID}:var:${vid}:order:${orderId}`);
        }
      } else {
        const keys = await redis.keys(`lock:wh:${warehouseID}:var:*:order:${orderId}`);
        if (keys.length > 0) await redis.del(...keys);
      }
    } catch (err) {}
  }
  memoryFallback.kv.delete(`lock:order:${orderId}`);
}

async function saveSessionCart(sessionId, cartState) {
  if (!sessionId) return;
  const key = `alifmart:session:${sessionId}:cart`;
  const payload = JSON.stringify(cartState);
  if (redis && redisReady) {
    try {
      await redis.set(key, payload, 'EX', 60 * 60 * 24 * 7);
      return;
    } catch (err) {}
  }
  memoryFallback.kv.set(key, payload);
}

async function getSessionCart(sessionId) {
  if (!sessionId) return null;
  const key = `alifmart:session:${sessionId}:cart`;
  if (redis && redisReady) {
    try {
      const raw = await redis.get(key);
      return raw ? JSON.parse(raw) : null;
    } catch (err) {}
  }
  const raw = memoryFallback.kv.get(key);
  return raw ? JSON.parse(raw) : null;
}

module.exports = {
  MAX_RADIUS_KM,
  LOCK_TTL_SECONDS,
  haversineKm,
  syncWarehousesGeo,
  findNearestWarehouseWithinRadius,
  isSellableStore,
  computeWarehouseStockFromDB,
  getWarehouseStockMap,
  getVariantStock,
  setVariantStock,
  invalidateWarehouseStock,
  acquireOrderStockLocks,
  getOrderLockTTL,
  releaseOrderStockLocks,
  saveSessionCart,
  getSessionCart
};
