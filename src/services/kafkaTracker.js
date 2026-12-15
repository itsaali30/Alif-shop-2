const EventEmitter = require('events');
const { Kafka } = require('kafkajs');

const TOPICS = {
  ORDER_STATUS: 'order-status-events',
  RIDER_GPS: 'rider-gps-stream'
};

class TrackingBus extends EventEmitter {}
const trackingBus = new TrackingBus();
trackingBus.setMaxListeners(200);

const latestOrderTracking = new Map();
const activeSimulations = new Map();

let producer = null;
let consumer = null;
let kafkaConnected = false;

async function initKafkaTracker() {
  const brokers = (process.env.KAFKA_BROKERS || 'localhost:9092')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);

  try {
    const kafka = new Kafka({
      clientId: 'alifmart-tracking-service',
      brokers,
      retry: { initialRetryTime: 500, retries: 5 }
    });

    const admin = kafka.admin();
    await admin.connect();
    await admin.createTopics({
      waitForLeaders: true,
      topics: [
        { topic: TOPICS.ORDER_STATUS, numPartitions: 1, replicationFactor: 1 },
        { topic: TOPICS.RIDER_GPS, numPartitions: 1, replicationFactor: 1 }
      ]
    }).catch(() => {});
    await admin.disconnect();

    producer = kafka.producer();
    await producer.connect();

    consumer = kafka.consumer({ groupId: `alifmart-sse-bridge-${Date.now()}` });
    await consumer.connect();
    await consumer.subscribe({ topic: TOPICS.ORDER_STATUS, fromBeginning: false });
    await consumer.subscribe({ topic: TOPICS.RIDER_GPS, fromBeginning: false });

    await consumer.run({
      eachMessage: async ({ topic, message }) => {
        try {
          const payload = JSON.parse(message.value.toString());
          handleIncomingKafkaTelemetry(topic, payload);
        } catch (err) {
          console.warn('⚠️ Kafka message parse error:', err.message);
        }
      }
    });

    kafkaConnected = true;
    console.log(`✅ Kafka Tracking Bridge active (${TOPICS.ORDER_STATUS}, ${TOPICS.RIDER_GPS})`);
  } catch (err) {
    kafkaConnected = false;
    console.warn('⚠️ Kafka broker unavailable, using local tracking stream fallback:', err.message);
  }
}

function handleIncomingKafkaTelemetry(topic, payload) {
  const orderId = String(payload.orderId || '');
  if (!orderId) return;

  const current = latestOrderTracking.get(orderId) || {
    orderId: Number(orderId),
    stage: 'PLACED',
    stageIndex: 0,
    countdownSeconds: 600,
    statusLabel: 'Order Placed',
    rider: null,
    history: []
  };

  if (topic === TOPICS.ORDER_STATUS) {
    current.stage = payload.stage || current.stage;
    current.stageIndex = payload.stageIndex ?? current.stageIndex;
    current.statusLabel = payload.statusLabel || current.statusLabel;
    current.countdownSeconds = payload.countdownSeconds ?? current.countdownSeconds;
    current.warehouseName = payload.warehouseName || current.warehouseName;
    current.warehouseId = payload.warehouseId || current.warehouseId;
    if (payload.warehouseLat != null) current.warehouseLat = payload.warehouseLat;
    if (payload.warehouseLng != null) current.warehouseLng = payload.warehouseLng;
    if (payload.customerLat != null) current.customerLat = payload.customerLat;
    if (payload.customerLng != null) current.customerLng = payload.customerLng;
    if (payload.customerAddress) current.customerAddress = payload.customerAddress;
    if (String(current.stage || '').toUpperCase() === 'DELIVERED') {
      current.deliveryCode = null;
    } else if (payload.deliveryCode !== undefined) {
      current.deliveryCode = payload.deliveryCode;
    }
    current.updatedAt = payload.timestamp || new Date().toISOString();
    current.kafkaTopic = TOPICS.ORDER_STATUS;
    if (payload.note) {
      current.history = [
        ...(current.history || []).slice(-15),
        { stage: current.stage, note: payload.note, timestamp: current.updatedAt }
      ];
    }
  } else if (topic === TOPICS.RIDER_GPS) {
    current.rider = {
      riderId: payload.riderId || 1,
      name: payload.name || 'Imran Khan',
      phone: payload.phone || '+91 98490 11223',
      bikePlate: payload.bikePlate || 'TS-09-EL-4410',
      rating: payload.rating || 4.9,
      lat: payload.lat,
      lng: payload.lng,
      speedKmh: payload.speedKmh || 28,
      heading: payload.heading || 45,
      etaSeconds: payload.etaSeconds ?? current.countdownSeconds,
      distanceRemainingKm: payload.distanceRemainingKm ?? 0.8
    };
    if (payload.etaSeconds !== undefined) {
      current.countdownSeconds = payload.etaSeconds;
    }
    current.updatedAt = payload.timestamp || new Date().toISOString();
    current.kafkaTopic = TOPICS.RIDER_GPS;
  }

  latestOrderTracking.set(orderId, current);
  trackingBus.emit(`order:${orderId}`, {
    topic,
    viaKafka: kafkaConnected,
    data: current
  });
}

async function publishOrderStatusEvent(event) {
  const payload = {
    ...event,
    timestamp: event.timestamp || new Date().toISOString()
  };

  if (producer && kafkaConnected) {
    try {
      await producer.send({
        topic: TOPICS.ORDER_STATUS,
        messages: [{ key: String(payload.orderId), value: JSON.stringify(payload) }]
      });
      return true;
    } catch (err) {
      console.warn('⚠️ Kafka produce order-status-events error:', err.message);
    }
  }

  handleIncomingKafkaTelemetry(TOPICS.ORDER_STATUS, payload);
  return false;
}

async function publishRiderGpsEvent(event) {
  const payload = {
    ...event,
    timestamp: event.timestamp || new Date().toISOString()
  };

  if (producer && kafkaConnected) {
    try {
      await producer.send({
        topic: TOPICS.RIDER_GPS,
        messages: [{ key: String(payload.orderId), value: JSON.stringify(payload) }]
      });
      return true;
    } catch (err) {
      console.warn('⚠️ Kafka produce rider-gps-stream error:', err.message);
    }
  }

  handleIncomingKafkaTelemetry(TOPICS.RIDER_GPS, payload);
  return false;
}

function getOrderTrackingSnapshot(orderId) {
  return latestOrderTracking.get(String(orderId)) || null;
}

function subscribeOrderTracking(orderId, listener) {
  const channel = `order:${String(orderId)}`;
  trackingBus.on(channel, listener);
  return () => trackingBus.off(channel, listener);
}

/**
 * Simulated Kafka Producer loop for 10-minute delivery tracking & rider GPS telemetry.
 * Emits:
 * - ORDER_PLACED (t=0s)
 * - PACKING (t=5s)
 * - ON_THE_WAY + live rider GPS ticks every 2.5s (t=10s..32s)
 * - DELIVERED (t=35s)
 */
function startOrderTrackingSimulation(orderInfo, prisma, clickhouse) {
  const orderId = Number(orderInfo.orderId);
  if (!orderId) return;

  if (activeSimulations.has(orderId)) {
    clearInterval(activeSimulations.get(orderId));
    activeSimulations.delete(orderId);
  }

  const whLat = Number(orderInfo.warehouseLat ?? 17.3841);
  const whLng = Number(orderInfo.warehouseLng ?? 78.4564);
  const custLat = Number(orderInfo.customerLat ?? 17.3895);
  const custLng = Number(orderInfo.customerLng ?? 78.4625);

  const riderProfile = {
    riderId: orderInfo.riderId || 1,
    name: orderInfo.riderName || 'Imran Khan',
    phone: orderInfo.riderPhone || '+91 98490 11223',
    bikePlate: orderInfo.bikePlate || 'TS-09-EL-4410',
    rating: 4.9
  };

  const startedAt = Date.now();
  let tick = 0;

  // Immediate ORDER_PLACED event
  publishOrderStatusEvent({
    orderId,
    warehouseId: orderInfo.warehouseId || 1,
    warehouseName: orderInfo.warehouseName || 'Chanchalguda Dark Store',
    warehouseLat: whLat,
    warehouseLng: whLng,
    customerLat: custLat,
    customerLng: custLng,
    customerAddress: orderInfo.customerAddress || 'Chanchalguda, Hyderabad',
    deliveryCode: orderInfo.deliveryCode || null,
    stage: 'PLACED',
    stageIndex: 0,
    statusLabel: 'Order Placed',
    countdownSeconds: 600,
    note: 'Order received by dark store'
  });

  publishRiderGpsEvent({
    orderId,
    ...riderProfile,
    lat: whLat,
    lng: whLng,
    speedKmh: 0,
    heading: 0,
    etaSeconds: 600,
    distanceRemainingKm: 1.8
  });

  const timer = setInterval(async () => {
    tick += 1;

    if (tick === 2) {
      await publishOrderStatusEvent({
        orderId,
        warehouseId: orderInfo.warehouseId || 1,
        warehouseName: orderInfo.warehouseName || 'Chanchalguda Dark Store',
        stage: 'PACKING',
        stageIndex: 1,
        statusLabel: 'Packing at Dark Store',
        countdownSeconds: 510,
        note: 'Picker & packer sealing items in insulated bag'
      });
      if (prisma) {
        prisma.orders.update({ where: { OrderID: orderId }, data: { Status: 'PACKING' } }).catch(() => {});
      }
    } else if (tick >= 4 && tick <= 13) {
      const progress = (tick - 3) / 10; // 0.1 -> 1.0
      const lat = Number((whLat + (custLat - whLat) * progress).toFixed(6));
      const lng = Number((whLng + (custLng - whLng) * progress).toFixed(6));
      const remainingKm = Number(Math.max(0.05, 1.8 * (1 - progress)).toFixed(2));
      const etaSec = Math.max(30, Math.round(480 * (1 - progress)));

      if (tick === 4) {
        await publishOrderStatusEvent({
          orderId,
          warehouseId: orderInfo.warehouseId || 1,
          warehouseName: orderInfo.warehouseName || 'Chanchalguda Dark Store',
          stage: 'ON_THE_WAY',
          stageIndex: 2,
          statusLabel: 'On the Way',
          countdownSeconds: etaSec,
          note: `${riderProfile.name} picked up order and is heading to you`
        });
        if (prisma) {
          prisma.orders.update({ where: { OrderID: orderId }, data: { Status: 'ON_THE_WAY' } }).catch(() => {});
        }
      }

      await publishRiderGpsEvent({
        orderId,
        ...riderProfile,
        lat,
        lng,
        speedKmh: 26 + Math.round(Math.random() * 10),
        heading: Math.round(progress * 90),
        etaSeconds: etaSec,
        distanceRemainingKm: remainingKm
      });
    } else if (tick >= 14) {
      clearInterval(timer);
      activeSimulations.delete(orderId);

      await publishRiderGpsEvent({
        orderId,
        ...riderProfile,
        lat: custLat,
        lng: custLng,
        speedKmh: 0,
        heading: 0,
        etaSeconds: 0,
        distanceRemainingKm: 0
      });

      await publishOrderStatusEvent({
        orderId,
        warehouseId: orderInfo.warehouseId || 1,
        warehouseName: orderInfo.warehouseName || 'Chanchalguda Dark Store',
        stage: 'DELIVERED',
        stageIndex: 3,
        statusLabel: 'Delivered in Under 10 Mins',
        countdownSeconds: 0,
        deliveryCode: null,
        note: 'Order delivered at doorstep'
      });

      if (prisma) {
        prisma.orders.update({
          where: { OrderID: orderId },
          data: { Status: 'DELIVERED', PaymentStatus: 'PAID' }
        }).catch(() => {});
      }

      if (clickhouse && clickhouse.logDeliverySLA) {
        const actualSeconds = Math.round((Date.now() - startedAt) / 1000);
        clickhouse.logDeliverySLA({
          orderId,
          warehouseId: orderInfo.warehouseId || 1,
          customerId: orderInfo.customerId || 1,
          riderId: riderProfile.riderId,
          promisedMinutes: 10,
          actualSeconds
        });
      }
    }
  }, 2500);

  activeSimulations.set(orderId, timer);
}

module.exports = {
  TOPICS,
  initKafkaTracker,
  publishOrderStatusEvent,
  publishRiderGpsEvent,
  getOrderTrackingSnapshot,
  subscribeOrderTracking,
  startOrderTrackingSimulation,
  isKafkaConnected: () => kafkaConnected
};
