require('dotenv').config();
const path = require('path');
const express = require('express');
const cors = require('cors');
const jwt = require('jsonwebtoken');
const multer = require('multer');
const { ApolloServer } = require('@apollo/server');
const { expressMiddleware } = require('@apollo/server/express4');
const { PrismaClient } = require('@prisma/client');

const typeDefs = require('./graphql/typeDefs');
const resolvers = require('./graphql/resolvers');
const redisService = require('./services/redisService');
const kafkaTracker = require('./services/kafkaTracker');
const clickhouse = require('./services/clickhouse');
const minioClient = require('./services/minioClient');

const PORT = parseInt(process.env.PORT || '3003', 10);
const JWT_SECRET = process.env.JWT_SECRET || 'alif-shop-customer-secret-key-2026';

const prisma = new PrismaClient();
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 8 * 1024 * 1024 } });

function extractCustomerFromReq(req) {
  const auth = req.headers.authorization || '';
  if (!auth.startsWith('Bearer ')) return null;
  try {
    return jwt.verify(auth.slice(7), JWT_SECRET);
  } catch (err) {
    return null;
  }
}

async function bootstrap() {
  const app = express();
  app.use(cors({ origin: true, credentials: true }));
  app.use(express.json({ limit: '10mb' }));
  app.use(express.urlencoded({ extended: true, limit: '10mb' }));

  // 1. Static assets (no-cache in dev/container so updates reflect immediately)
  app.use(express.static(path.join(__dirname, 'public'), { etag: true, maxAge: 0 }));

  // 2. Health endpoint
  app.get('/health', (req, res) => {
    res.json({
      status: 'ok',
      service: 'AlifMart 10-Min Quick Commerce',
      port: PORT,
      kafkaConnected: kafkaTracker.isKafkaConnected(),
      adminDashboardUrl: 'http://localhost:3000/admin/stores?warehouseID=1',
      timestamp: new Date().toISOString()
    });
  });

  // 3. MinIO Direct Multipart Upload for Replacement Photo Proofs
  app.post('/api/upload/replacement-proof', upload.single('photo'), async (req, res) => {
    try {
      if (!req.file) return res.status(400).json({ error: 'No photo uploaded' });
      const ext = path.extname(req.file.originalname || '.png') || '.png';
      const objectName = `proof-${Date.now()}-${Math.floor(Math.random() * 10000)}${ext}`;
      const url = await minioClient.uploadBuffer(
        minioClient.BUCKETS.REPLACEMENTS,
        objectName,
        req.file.buffer,
        req.file.mimetype || 'image/png'
      );
      res.json({ success: true, url, objectName });
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  });

  // 4. MinIO Media Proxy Route (fallback / CORS-free stream)
  const serveMinioObject = async (req, res) => {
    try {
      const { bucket, object } = req.params;
      const stream = await minioClient.getObjectStream(bucket, object);
      const lower = (object || '').toLowerCase();
      if (lower.endsWith('.svg')) res.setHeader('Content-Type', 'image/svg+xml');
      else if (lower.endsWith('.png')) res.setHeader('Content-Type', 'image/png');
      else if (lower.endsWith('.webp')) res.setHeader('Content-Type', 'image/webp');
      else if (lower.endsWith('.jpg') || lower.endsWith('.jpeg')) res.setHeader('Content-Type', 'image/jpeg');
      stream.on('error', () => {
        if (!res.headersSent) res.status(404).json({ error: 'Media object not found' });
      });
      stream.pipe(res);
    } catch (err) {
      res.status(404).json({ error: 'Media object not found' });
    }
  };
  app.get('/media/:bucket/:object(*)', serveMinioObject);
  app.get('/storage/:bucket/:object(*)', serveMinioObject);

  // 5. Admin Warehouse Sync Hook (connected to http://localhost:3000/admin/stores)
  app.post('/api/admin/sync-warehouse/:warehouseId', async (req, res) => {
    try {
      const whId = parseInt(req.params.warehouseId, 10) || 1;
      await redisService.syncWarehousesGeo(prisma);
      await redisService.invalidateWarehouseStock(whId);
      const stockMap = await redisService.getWarehouseStockMap(whId, prisma, true);
      res.json({ success: true, warehouseID: whId, syncedVariants: Object.keys(stockMap).length });
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  });

  // 6. OpenStreetMap Nominatim Proxy (https://nominatim.openstreetmap.org)
  app.get('/api/nominatim/reverse', async (req, res) => {
    const lat = parseFloat(req.query.lat);
    const lon = parseFloat(req.query.lon ?? req.query.lng);
    if (!Number.isFinite(lat) || !Number.isFinite(lon)) {
      return res.status(400).json({ error: 'Valid lat and lon parameters are required' });
    }
    const url = `https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat=${encodeURIComponent(lat)}&lon=${encodeURIComponent(lon)}`;
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 5000);
      const upstream = await fetch(url, {
        headers: {
          'User-Agent': 'AlifMart-QuickCommerce/2.0 (support@alifmart.in)',
          'Accept-Language': 'en'
        },
        signal: controller.signal
      });
      clearTimeout(timer);
      if (!upstream.ok) {
        return res.json({
          source: 'nominatim-fallback',
          nominatimUrl: url,
          lat,
          lon,
          display_name: `${lat.toFixed(5)}, ${lon.toFixed(5)}`
        });
      }
      const data = await upstream.json();
      return res.json({ ...data, source: 'nominatim.openstreetmap.org', nominatimUrl: url });
    } catch (err) {
      return res.json({
        source: 'nominatim-fallback',
        nominatimUrl: url,
        lat,
        lon,
        display_name: `${lat.toFixed(5)}, ${lon.toFixed(5)}`
      });
    }
  });

  app.get('/api/nominatim/search', async (req, res) => {
    const q = String(req.query.q || '').trim();
    if (!q) return res.json([]);
    const url = `https://nominatim.openstreetmap.org/search?format=jsonv2&q=${encodeURIComponent(q)}&limit=5`;
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 5000);
      const upstream = await fetch(url, {
        headers: {
          'User-Agent': 'AlifMart-QuickCommerce/2.0 (support@alifmart.in)',
          'Accept-Language': 'en'
        },
        signal: controller.signal
      });
      clearTimeout(timer);
      if (!upstream.ok) return res.json([]);
      const data = await upstream.json();
      return res.json(Array.isArray(data) ? data : []);
    } catch (err) {
      return res.json([]);
    }
  });

  // 7. Kafka-Fed Server-Sent Events (SSE) Stream Bridge for Order & Rider Tracking ONLY
  app.get('/api/tracking/stream/:orderId', async (req, res) => {
    const orderId = parseInt(req.params.orderId, 10);
    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache');
    res.setHeader('Connection', 'keep-alive');
    res.flushHeaders && res.flushHeaders();

    const sendEvent = (payload) => {
      res.write(`data: ${JSON.stringify(payload)}\n\n`);
    };

    const stageMap = {
      PENDING_PAYMENT: { idx: 0, label: 'Awaiting Payment', eta: 600 },
      PLACED: { idx: 0, label: 'Order Placed', eta: 570 },
      CONFIRMED: { idx: 0, label: 'Order Confirmed', eta: 540 },
      PAID: { idx: 0, label: 'Payment Verified', eta: 540 },
      PICKING: { idx: 1, label: 'Picker Collecting Items', eta: 480 },
      PICKED: { idx: 1, label: 'Items Picked', eta: 460 },
      READY_FOR_PACKING: { idx: 1, label: 'Packing at Dark Store', eta: 450 },
      PACKING: { idx: 1, label: 'Packing at Dark Store', eta: 450 },
      PACKED: { idx: 1, label: 'Order Packed', eta: 435 },
      BIN_PLACED: { idx: 1, label: 'Packed & Placed in Dispatch Bin', eta: 420 },
      DISPATCH_READY: { idx: 1, label: 'Ready for Rider Pickup', eta: 400 },
      READY_FOR_PICKUP: { idx: 1, label: 'Ready for Rider Pickup', eta: 400 },
      ASSIGNED: { idx: 1, label: 'Rider Assigned — Heading to Bin', eta: 360 },
      ACCEPTED: { idx: 1, label: 'Rider Accepted Order', eta: 330 },
      ARRIVED_AT_STORE: { idx: 1, label: 'Rider at Dark Store Bin', eta: 300 },
      PICKED_UP: { idx: 2, label: 'Picked Up by Rider', eta: 240 },
      OUT_FOR_DELIVERY: { idx: 2, label: 'Out for Delivery', eta: 200 },
      ON_THE_WAY: { idx: 2, label: 'On the Way', eta: 180 },
      ARRIVED_AT_CUSTOMER: { idx: 2, label: 'Rider Arrived at Your Location', eta: 30 },
      DELIVERED: { idx: 3, label: 'Delivered', eta: 0 },
      CANCELLED: { idx: 0, label: 'Order Cancelled', eta: 0 }
    };

    async function buildDbTrackingSnapshot() {
      if (!Number.isFinite(orderId)) return null;
      const ord = await prisma.orders.findUnique({ where: { OrderID: orderId } }).catch(() => null);
      if (!ord) return null;
      const store = await prisma.stores.findUnique({ where: { StoreID: ord.StoreID } }).catch(() => null);
      const wh = store ? await prisma.warehouses.findUnique({ where: { WarehouseID: store.WarehouseID } }).catch(() => null) : null;
      const addr = ord.AddressID
        ? await prisma.customerAddresses.findUnique({ where: { AddressID: ord.AddressID } }).catch(() => null)
        : null;
      const histRows = await prisma.orderStatusHistory.findMany({
        where: { OrderID: orderId },
        orderBy: { HistoryID: 'desc' },
        take: 15
      }).catch(() => []);

      const dbStatusUpper = String(ord.Status || 'PLACED').toUpperCase();
      const visibleCode = ['DELIVERED', 'CANCELLED', 'RETURNED', 'PENDING_PAYMENT', 'PAYMENT_FAILED'].includes(dbStatusUpper)
        ? null
        : (ord.DeliveryCode || null);

      let riderObj = null;
      if (ord.RiderID) {
        const rRow = await prisma.riders.findUnique({ where: { RiderID: ord.RiderID } }).catch(() => null);
        const rUser = rRow ? await prisma.users.findUnique({ where: { UserID: rRow.UserID } }).catch(() => null) : null;
        if (rRow) {
          let rLat = wh ? wh.Lat : 17.3841;
          let rLng = wh ? wh.Long : 78.4564;
          if (['ARRIVED_AT_CUSTOMER', 'DELIVERED'].includes(dbStatusUpper) && addr) {
            rLat = addr.Lat;
            rLng = addr.Long;
          } else if (['OUT_FOR_DELIVERY', 'ON_THE_WAY', 'PICKED_UP'].includes(dbStatusUpper) && wh && addr) {
            rLat = Number(((wh.Lat + addr.Lat) / 2).toFixed(6));
            rLng = Number(((wh.Long + addr.Long) / 2).toFixed(6));
          }
          riderObj = {
            riderId: rRow.RiderID,
            name: rUser ? `${rUser.UserNameFirst} ${rUser.UserNameLast || ''}`.trim() : `Rider #${rRow.RiderID}`,
            phone: rUser?.Mobile || '+91 98490 11223',
            bikePlate: rRow.LicenseNo || rRow.VehicleType || 'Two-Wheeler',
            rating: rRow.Rating || 4.9,
            lat: rLat,
            lng: rLng,
            speedKmh: ['ON_THE_WAY', 'OUT_FOR_DELIVERY', 'PICKED_UP'].includes(dbStatusUpper) ? 29 : 0,
            heading: 45,
            etaSeconds: dbStatusUpper === 'DELIVERED' ? 0 : (stageMap[dbStatusUpper]?.eta || 240),
            distanceRemainingKm: dbStatusUpper === 'DELIVERED' ? 0 : (dbStatusUpper === 'ARRIVED_AT_CUSTOMER' ? 0.05 : 1.4)
          };
        }
      }

      const st = stageMap[dbStatusUpper] || stageMap.PLACED;
      const kafkaSnap = kafkaTracker.getOrderTrackingSnapshot(orderId);
      return {
        orderId,
        warehouseId: wh ? wh.WarehouseID : 1,
        warehouseName: wh ? wh.Name : 'Chanchalguda Dark Store',
        warehouseLat: wh ? wh.Lat : 17.3841,
        warehouseLng: wh ? wh.Long : 78.4564,
        customerLat: addr ? addr.Lat : 17.389,
        customerLng: addr ? addr.Long : 78.462,
        customerAddress: addr ? `${addr.AddressLine1}, ${addr.Area || addr.City}` : 'Chanchalguda, Hyderabad',
        deliveryCode: visibleCode,
        dispatchBinId: ord.DispatchBinID || null,
        stage: dbStatusUpper,
        stageIndex: st.idx,
        statusLabel: st.label,
        countdownSeconds: st.eta,
        rider: riderObj || (kafkaSnap ? kafkaSnap.rider : null),
        history: histRows.reverse().map((h) => ({
          stage: h.Status,
          note: h.Comment || h.Location,
          timestamp: h.Timestamp
        })),
        updatedAt: new Date().toISOString()
      };
    }

    let lastSignature = '';
    const initialSnap = await buildDbTrackingSnapshot();
    if (initialSnap) {
      lastSignature = `${initialSnap.stage}|${initialSnap.deliveryCode}|${initialSnap.dispatchBinId}|${initialSnap.rider?.riderId || ''}|${initialSnap.history.length}`;
      sendEvent({ topic: 'snapshot', viaKafka: kafkaTracker.isKafkaConnected(), data: initialSnap });
    }

    const dbPoller = setInterval(async () => {
      try {
        const snap = await buildDbTrackingSnapshot();
        if (!snap) return;
        const sig = `${snap.stage}|${snap.deliveryCode}|${snap.dispatchBinId}|${snap.rider?.riderId || ''}|${snap.history.length}`;
        if (sig !== lastSignature) {
          lastSignature = sig;
          sendEvent({ topic: 'db-sync', viaKafka: kafkaTracker.isKafkaConnected(), data: snap });
        }
      } catch (e) {}
    }, 2000);

    const unsubscribe = kafkaTracker.subscribeOrderTracking(orderId, (eventPayload) => {
      sendEvent(eventPayload);
    });

    const heartbeat = setInterval(() => {
      res.write(`: keepalive ${Date.now()}\n\n`);
    }, 15000);

    req.on('close', () => {
      clearInterval(heartbeat);
      clearInterval(dbPoller);
      unsubscribe();
      res.end();
    });
  });

  // Trigger / replay live Kafka rider GPS telemetry for testing
  app.post('/api/tracking/simulate/:orderId', async (req, res) => {
    const orderId = parseInt(req.params.orderId, 10);
    const ord = await prisma.orders.findUnique({ where: { OrderID: orderId } }).catch(() => null);
    const store = ord ? await prisma.stores.findUnique({ where: { StoreID: ord.StoreID } }).catch(() => null) : null;
    const wh = store ? await prisma.warehouses.findUnique({ where: { WarehouseID: store.WarehouseID } }).catch(() => null) : null;
    const addr = ord && ord.AddressID
      ? await prisma.customerAddresses.findUnique({ where: { AddressID: ord.AddressID } }).catch(() => null)
      : null;

    const stUpper = String(ord?.Status || '').toUpperCase();
    const code = stUpper === 'DELIVERED' ? null : (ord?.DeliveryCode || null);

    kafkaTracker.startOrderTrackingSimulation(
      {
        orderId,
        customerId: ord ? ord.CustomerID : 1,
        warehouseId: wh ? wh.WarehouseID : 1,
        warehouseName: wh ? wh.Name : 'Chanchalguda Dark Store',
        warehouseLat: wh ? wh.Lat : 17.3841,
        warehouseLng: wh ? wh.Long : 78.4564,
        customerLat: addr ? addr.Lat : 17.389,
        customerLng: addr ? addr.Long : 78.462,
        customerAddress: addr ? `${addr.AddressLine1}, ${addr.Area || addr.City}` : 'Chanchalguda, Hyderabad',
        deliveryCode: code
      },
      prisma,
      clickhouse
    );
    res.json({ success: true, message: `Kafka live tracking simulation started for order ${orderId}` });
  });

  // Internal Kafka status bridge for WMS / Rider / Admin
  app.post('/api/internal/kafka-status', async (req, res) => {
    try {
      const payload = req.body || {};
      if (!payload.orderId) return res.status(400).json({ error: 'orderId required' });
      const stageUpper = String(payload.stage || 'PLACED').toUpperCase();
      const idxMap = {
        PLACED: 0, CONFIRMED: 0, PAID: 0, CANCELLED: 0,
        PICKING: 1, PICKED: 1, PACKING: 1, PACKED: 1, READY_FOR_PACKING: 1,
        BIN_PLACED: 1, READY_FOR_PICKUP: 1, DISPATCH_READY: 1, ASSIGNED: 1, ACCEPTED: 1, ARRIVED_AT_STORE: 1,
        PICKED_UP: 2, OUT_FOR_DELIVERY: 2, ON_THE_WAY: 2, ARRIVED_AT_CUSTOMER: 2,
        DELIVERED: 3
      };
      await kafkaTracker.publishOrderStatusEvent({
        ...payload,
        orderId: Number(payload.orderId),
        stage: stageUpper,
        stageIndex: payload.stageIndex ?? (idxMap[stageUpper] ?? 1)
      });
      if (payload.rider && payload.rider.lat != null && payload.rider.lng != null) {
        await kafkaTracker.publishRiderGpsEvent({
          orderId: Number(payload.orderId),
          ...payload.rider
        });
      }
      res.json({ success: true });
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  });

  // 7. REST Order API fallback
  app.use('/api/orders', require('./routes/order.routes'));

  // 8. GraphQL Server (/graphql)
  const apolloServer = new ApolloServer({
    typeDefs,
    resolvers,
    introspection: true
  });
  await apolloServer.start();

  app.use(
    '/graphql',
    expressMiddleware(apolloServer, {
      context: async ({ req }) => ({
        prisma,
        customer: extractCustomerFromReq(req)
      })
    })
  );

  // 8. SPA History Fallback for all frontend routes
  app.get('*', (req, res) => {
    res.sendFile(path.join(__dirname, 'public', 'index.html'));
  });

  // Initialize background connections
  await prisma.$executeRawUnsafe(
    'ALTER TABLE "Warehouses" ADD COLUMN IF NOT EXISTS "RadiusKm" DOUBLE PRECISION DEFAULT 3.1'
  ).catch(() => {});
  await minioClient.initMinioBuckets().catch((err) => console.warn('⚠️ MinIO init warning:', err.message));
  await redisService.syncWarehousesGeo(prisma).catch((err) => console.warn('⚠️ Redis geo sync warning:', err.message));
  kafkaTracker.initKafkaTracker().catch((err) => console.warn('⚠️ Kafka tracker init warning:', err.message));

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`⚡ AlifMart Quick-Commerce running on http://localhost:${PORT}`);
    console.log(`🔮 GraphQL API ready at http://localhost:${PORT}/graphql`);
    console.log(`📡 Kafka SSE Tracking Bridge at http://localhost:${PORT}/api/tracking/stream/:orderId`);
    console.log(`🏭 Connected to Admin Warehouse Dashboard at http://localhost:3000/admin/stores?warehouseID=1`);
  });
}

bootstrap().catch((err) => {
  console.error('❌ Fatal startup error:', err);
  process.exit(1);
});
