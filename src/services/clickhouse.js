const { createClient } = require('@clickhouse/client');

let chClient = null;
let chReady = false;
const memoryAnalyticsBuffer = [];

function getTimestampString() {
  return new Date().toISOString().replace('T', ' ').substring(0, 19);
}

async function initClickHouse() {
  try {
    chClient = createClient({
      url: process.env.CLICKHOUSE_HOST || 'http://localhost:8123',
      username: process.env.CLICKHOUSE_USER || 'default',
      password: process.env.CLICKHOUSE_PASSWORD || '',
      database: process.env.CLICKHOUSE_DATABASE || 'default'
    });

    const ping = await chClient.ping();
    if (!ping.success) throw new Error('ClickHouse ping returned false');
    chReady = true;
    console.log('✅ ClickHouse connected (AlifMart Search, Impressions, Stockouts & SLA Analytics)');

    await chClient.command({
      query: `
        CREATE TABLE IF NOT EXISTS alifmart_search_events (
          event_time DateTime DEFAULT now(),
          customer_id UInt32,
          warehouse_id UInt32,
          query String,
          results_count UInt32
        ) ENGINE = MergeTree()
        ORDER BY (warehouse_id, event_time)
      `
    });

    await chClient.command({
      query: `
        CREATE TABLE IF NOT EXISTS alifmart_product_impressions (
          event_time DateTime DEFAULT now(),
          customer_id UInt32,
          warehouse_id UInt32,
          product_id UInt32,
          variant_id UInt32,
          stock_qty Int32,
          source String
        ) ENGINE = MergeTree()
        ORDER BY (warehouse_id, product_id, event_time)
      `
    });

    await chClient.command({
      query: `
        CREATE TABLE IF NOT EXISTS alifmart_stockout_misses (
          event_time DateTime DEFAULT now(),
          customer_id UInt32,
          warehouse_id UInt32,
          product_id UInt32,
          variant_id UInt32,
          requested_qty UInt32,
          available_qty Int32,
          reason String
        ) ENGINE = MergeTree()
        ORDER BY (warehouse_id, event_time)
      `
    });

    await chClient.command({
      query: `
        CREATE TABLE IF NOT EXISTS alifmart_delivery_sla (
          event_time DateTime DEFAULT now(),
          order_id UInt32,
          warehouse_id UInt32,
          customer_id UInt32,
          rider_id UInt32,
          promised_minutes UInt16,
          actual_seconds UInt32,
          sla_met UInt8
        ) ENGINE = MergeTree()
        ORDER BY (warehouse_id, order_id, event_time)
      `
    });
  } catch (err) {
    chReady = false;
    console.warn('⚠️ ClickHouse analytics fallback active:', err.message);
  }
}

initClickHouse();

async function insertRow(table, row) {
  memoryAnalyticsBuffer.push({ table, ...row });
  if (memoryAnalyticsBuffer.length > 500) memoryAnalyticsBuffer.shift();

  if (chClient && chReady) {
    chClient.insert({
      table,
      values: [row],
      format: 'JSONEachRow'
    }).catch((err) => {
      console.warn(`⚠️ ClickHouse insert(${table}) warning:`, err.message);
    });
  }
}

function logSearchQuery({ customerId = 0, warehouseId = 0, query = '', resultsCount = 0 }) {
  if (!query || !String(query).trim()) return;
  insertRow('alifmart_search_events', {
    event_time: getTimestampString(),
    customer_id: Number(customerId) || 0,
    warehouse_id: Number(warehouseId) || 0,
    query: String(query).trim().slice(0, 200),
    results_count: Number(resultsCount) || 0
  });
}

function logProductImpression({ customerId = 0, warehouseId = 0, productId = 0, variantId = 0, stockQty = 0, source = 'shelf' }) {
  insertRow('alifmart_product_impressions', {
    event_time: getTimestampString(),
    customer_id: Number(customerId) || 0,
    warehouse_id: Number(warehouseId) || 0,
    product_id: Number(productId) || 0,
    variant_id: Number(variantId) || 0,
    stock_qty: Number(stockQty) || 0,
    source: String(source || 'shelf')
  });
}

function logStockoutMiss({ customerId = 0, warehouseId = 0, productId = 0, variantId = 0, requestedQty = 1, availableQty = 0, reason = 'OUT_OF_STOCK' }) {
  insertRow('alifmart_stockout_misses', {
    event_time: getTimestampString(),
    customer_id: Number(customerId) || 0,
    warehouse_id: Number(warehouseId) || 0,
    product_id: Number(productId) || 0,
    variant_id: Number(variantId) || 0,
    requested_qty: Number(requestedQty) || 1,
    available_qty: Number(availableQty) || 0,
    reason: String(reason || 'OUT_OF_STOCK')
  });
}

function logDeliverySLA({ orderId = 0, warehouseId = 0, customerId = 0, riderId = 0, promisedMinutes = 10, actualSeconds = 0 }) {
  const slaMet = actualSeconds <= promisedMinutes * 60 ? 1 : 0;
  insertRow('alifmart_delivery_sla', {
    event_time: getTimestampString(),
    order_id: Number(orderId) || 0,
    warehouse_id: Number(warehouseId) || 0,
    customer_id: Number(customerId) || 0,
    rider_id: Number(riderId) || 0,
    promised_minutes: Number(promisedMinutes) || 10,
    actual_seconds: Number(actualSeconds) || 0,
    sla_met: slaMet
  });
}

module.exports = {
  logSearchQuery,
  logProductImpression,
  logStockoutMiss,
  logDeliverySLA,
  getRecentAnalytics: () => memoryAnalyticsBuffer.slice(-50)
};
