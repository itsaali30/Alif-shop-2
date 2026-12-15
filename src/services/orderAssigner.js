const { cache } = require('../config/redis');

async function getAssignmentMode(prisma) {
  try {
    const setting = await prisma.appSettings.findUnique({
      where: { Key: 'order_assignment_mode' }
    });
    const val = (setting?.Value || 'AUTO').toUpperCase();
    return val === 'MANUAL' ? 'MANUAL' : 'AUTO';
  } catch (e) {
    return 'AUTO';
  }
}

async function notifyWmsPicker(userId, payload) {
  const urls = [
    process.env.WMS_URL ? `${process.env.WMS_URL}/api/picker/internal-notify` : null,
    'http://wms:3001/api/picker/internal-notify',
    'http://localhost:3001/api/picker/internal-notify'
  ].filter(Boolean);

  for (const url of urls) {
    try {
      const controller = new AbortController();
      const t = setTimeout(() => controller.abort(), 1200);
      const res = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ userId, ...payload }),
        signal: controller.signal
      });
      clearTimeout(t);
      if (res.ok) return true;
    } catch (e) {}
  }
  return false;
}

async function notifyRiderApp(riderId, payload) {
  const urls = [
    process.env.RIDER_URL ? `${process.env.RIDER_URL}/api/orders/internal-notify` : null,
    'http://alif-delivery:3002/api/orders/internal-notify',
    'http://localhost:3002/api/orders/internal-notify'
  ].filter(Boolean);

  for (const url of urls) {
    try {
      const controller = new AbortController();
      const t = setTimeout(() => controller.abort(), 1200);
      const res = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ riderId, ...payload }),
        signal: controller.signal
      });
      clearTimeout(t);
      if (res.ok) return true;
    } catch (e) {}
  }
  return false;
}

async function resolveStockShelfId(prisma, variantId, fallbackShelfId = 1) {
  const vId = Number(variantId);
  const variant = vId ? await prisma.variants.findUnique({ where: { VariantID: vId } }).catch(() => null) : null;
  const stocks = vId
    ? await prisma.stocks.findMany({
        where: { VariantID: vId, OnHandQty: { gt: 0 } },
        orderBy: [{ OnHandQty: 'desc' }, { StockID: 'asc' }]
      })
    : [];

  if (stocks.length > 0) {
    const storeIds = [...new Set(stocks.map((s) => s.StoreID))];
    const stores = await prisma.stores.findMany({ where: { StoreID: { in: storeIds } } });
    const storeMap = new Map(stores.map((s) => [s.StoreID, s]));
    const isBlocked = (st) => {
      if (!st) return false;
      const n = String(st.StoreName || '').toLowerCase();
      const t = String(st.Type || '').toLowerCase();
      return ['dispatch', 'expired', 'damange', 'damage', 'return'].some((k) => n.includes(k) || t.includes(k));
    };
    const isFloor = (st) => {
      if (!st) return false;
      const n = String(st.StoreName || '').toLowerCase();
      const t = String(st.Type || '').toLowerCase();
      return n.includes('floor') || t === 'floor';
    };
    const nonFloor = stocks.find((s) => !isBlocked(storeMap.get(s.StoreID)) && !isFloor(storeMap.get(s.StoreID)));
    const anySellable = stocks.find((s) => !isBlocked(storeMap.get(s.StoreID)));
    if (nonFloor) return nonFloor.ShelfID;
    if (anySellable) return anySellable.ShelfID;
  }

  return variant?.ShelfID || fallbackShelfId || 1;
}

async function findBestFreePicker(prisma, storeId = 1, excludeUserIds = [], orderId = null) {
  const pickerUsers = await prisma.users.findMany({
    where: {
      IsActive: true,
      Role: { in: ['picker', 'Picker', 'PICKER'] }
    },
    orderBy: [{ IsOnline: 'desc' }, { LastActiveAt: 'desc' }, { UserID: 'asc' }]
  });

  if (!pickerUsers.length) return null;

  const activePickLists = await prisma.pickLists.findMany({
    where: { Status: { in: ['ASSIGNED', 'PICKING', 'PACKING'] } }
  });

  const loadByStaff = {};
  for (const pl of activePickLists) {
    loadByStaff[pl.StaffID] = (loadByStaff[pl.StaffID] || 0) + 1;
  }

  const candidates = [];
  for (const u of pickerUsers) {
    if (excludeUserIds.includes(u.UserID)) continue;
    if (orderId) {
      try {
        const rej = await cache.get(`wms:rejected_order:${u.UserID}:${orderId}`);
        if (rej) continue;
      } catch (e) {}
    }

    let staff = await prisma.staff.findFirst({ where: { UserID: u.UserID } });
    if (!staff) {
      staff = await prisma.staff.create({
        data: { UserID: u.UserID, StoreID: storeId || 1, RoleID: 4, Status: 'ACTIVE', JoiningDate: new Date() }
      });
    }

    let isDutyOn = false;
    let onBreak = false;
    let parsedDuty = null;
    try {
      const dutyRaw = await cache.get(`wms:duty:${u.UserID}`);
      parsedDuty = dutyRaw ? (typeof dutyRaw === 'string' ? JSON.parse(dutyRaw) : dutyRaw) : null;
      if (parsedDuty) {
        isDutyOn = parsedDuty.duty === 'ON';
        onBreak = Boolean(parsedDuty.onBreak);
      }
    } catch (e) {}

    if (onBreak) continue;
    if (parsedDuty && parsedDuty.duty !== 'ON') continue;
    if (!isDutyOn && !u.IsOnline) continue;

    const load = loadByStaff[staff.StaffID] || 0;
    // Only assign to a FREE picker (0 active picking/packing tasks)
    if (load > 0) continue;

    const lastActiveMs = u.LastActiveAt ? new Date(u.LastActiveAt).getTime() : 0;

    candidates.push({
      user: u,
      staff,
      load,
      isFree: 1,
      isDutyOn: isDutyOn ? 1 : 0,
      isAvailable: 1,
      lastActiveMs
    });
  }

  if (!candidates.length) return null;

  // Prioritize: 1) Duty ON, 2) Most recently active/logged in
  candidates.sort((a, b) =>
    (b.isDutyOn - a.isDutyOn) ||
    (b.lastActiveMs - a.lastActiveMs) ||
    (a.user.UserID - b.user.UserID)
  );

  return candidates[0];
}

async function findBestFreeRider(prisma, storeId = 1, excludeRiderIds = []) {
  const riderUsers = await prisma.users.findMany({
    where: {
      IsActive: true,
      Role: { in: ['rider', 'Rider', 'RIDER'] }
    }
  });
  for (const ru of riderUsers) {
    const existing = await prisma.riders.findFirst({ where: { UserID: ru.UserID } });
    if (!existing) {
      await prisma.riders.create({
        data: {
          UserID: ru.UserID,
          StoreID: storeId || 1,
          VehicleType: 'Two-Wheeler',
          Status: 'ACTIVE',
          Rating: 4.9,
          IsActive: true
        }
      });
    }
  }

  const allRiders = await prisma.riders.findMany({
    where: { IsActive: true },
    orderBy: { RiderID: 'asc' }
  });
  if (!allRiders.length) return null;

  const activeDeliveryOrders = await prisma.orders.findMany({
    where: {
      RiderID: { not: null },
      Status: { in: ['ASSIGNED', 'ACCEPTED', 'ARRIVED_AT_STORE', 'PICKED_UP', 'OUT_FOR_DELIVERY', 'ON_THE_WAY', 'ARRIVED_AT_CUSTOMER'] }
    },
    select: { RiderID: true }
  });
  const loadByRider = {};
  for (const o of activeDeliveryOrders) {
    if (o.RiderID) loadByRider[o.RiderID] = (loadByRider[o.RiderID] || 0) + 1;
  }

  const uIds = allRiders.map((r) => r.UserID).filter(Boolean);
  const users = uIds.length ? await prisma.users.findMany({ where: { UserID: { in: uIds } } }) : [];
  const userMap = new Map(users.map((u) => [u.UserID, u]));

  const candidates = [];
  for (const r of allRiders) {
    if (excludeRiderIds.includes(r.RiderID)) continue;
    const u = userMap.get(r.UserID);
    let isDutyOnline = false;
    try {
      const duty = await cache.get(`rider_duty:${r.RiderID}`);
      isDutyOnline = duty === 'ONLINE';
    } catch (e) {}
    const load = loadByRider[r.RiderID] || 0;
    const isFree = load === 0 ? 1 : 0;
    const isOnline = (isDutyOnline || (u && u.IsOnline)) ? 1 : 0;
    candidates.push({
      rider: r,
      user: u,
      load,
      isFree,
      isOnline
    });
  }

  if (!candidates.length) return null;

  candidates.sort((a, b) =>
    (b.isOnline - a.isOnline) ||
    (b.isFree - a.isFree) ||
    (a.load - b.load) ||
    (a.rider.RiderID - b.rider.RiderID)
  );

  return candidates[0];
}

/**
 * Auto-assign a free/online/recently-logged-in Picker to a newly placed order.
 * Rider is NOT assigned yet — Rider is assigned when Picker finishes BIN_PLACED.
 */
async function autoAssignPickerForOrder(prisma, orderId, options = {}) {
  const order = await prisma.orders.findUnique({ where: { OrderID: Number(orderId) } });
  if (!order) return { assigned: false, error: 'Order not found' };

  const storeId = order.StoreID || 1;
  const best = await findBestFreePicker(prisma, storeId, options.excludeUserIds || [], order.OrderID);
  if (!best) {
    return { assigned: false, mode: 'AUTO', status: order.Status || 'PLACED', picker: null, rider: null };
  }

  let pickList = await prisma.pickLists.findFirst({ where: { OrderID: order.OrderID } });
  if (!pickList) {
    pickList = await prisma.pickLists.create({
      data: {
        OrderID: order.OrderID,
        StoreID: storeId,
        StaffID: best.staff.StaffID,
        Status: 'ASSIGNED',
        CreatedAt: new Date()
      }
    });
    const items = await prisma.orderItems.findMany({ where: { OrderID: order.OrderID } });
    for (const it of items) {
      const resolvedShelfId = await resolveStockShelfId(prisma, it.VariantID, 1);
      await prisma.pickListItems.create({
        data: {
          PickListID: pickList.PickListID,
          VariantID: it.VariantID,
          ShelfID: resolvedShelfId,
          QtyToPick: it.Qty || 1,
          QtyPicked: 0,
          BinScanned: false,
          Status: 'PENDING'
        }
      });
    }
  } else {
    pickList = await prisma.pickLists.update({
      where: { PickListID: pickList.PickListID },
      data: { StaffID: best.staff.StaffID, Status: 'ASSIGNED' }
    });
  }

  const assignedPicker = {
    staffId: best.staff.StaffID,
    userId: best.user.UserID,
    name: `${best.user.UserNameFirst} ${best.user.UserNameLast || ''}`.trim()
  };

  const updated = await prisma.orders.update({
    where: { OrderID: order.OrderID },
    data: {
      PickerStaffID: assignedPicker.staffId,
      PickerUserID: assignedPicker.userId,
      AssignmentMode: 'AUTO',
      AssignedAt: new Date(),
      Status: 'PICKING'
    }
  });

  await prisma.orderStatusHistory.create({
    data: {
      OrderID: order.OrderID,
      Status: 'PICKING',
      Location: `Store #${storeId}`,
      Comment: `Auto-assigned to free picker ${assignedPicker.name}`,
      Timestamp: new Date()
    }
  });

  // Notify WMS terminal in real-time
  notifyWmsPicker(assignedPicker.userId, {
    event: 'order:assigned',
    pickListId: pickList.PickListID,
    orderId: order.OrderID,
    message: `New Order #ALIF-${String(order.OrderID).padStart(5, '0')} assigned! Auto-accepting in 20s.`
  }).catch(() => {});

  return {
    assigned: true,
    mode: 'AUTO',
    status: updated.Status,
    picker: assignedPicker,
    rider: null
  };
}

async function autoAssignOrderIfEnabled(prisma, orderId) {
  const mode = await getAssignmentMode(prisma);
  if (mode !== 'AUTO') {
    return { assigned: false, mode: 'MANUAL', status: 'PLACED', picker: null, rider: null };
  }
  return autoAssignPickerForOrder(prisma, orderId);
}

async function autoAssignOrder(prisma, orderId) {
  return autoAssignPickerForOrder(prisma, orderId);
}

async function autoAssignReturnActors(prisma, returnId) {
  const ret = await prisma.orderReturns.findUnique({ where: { ReturnID: Number(returnId) } });
  if (!ret) return { assigned: false };
  const storeId = ret.StoreID || 1;
  const bestPicker = await findBestFreePicker(prisma, storeId);
  const bestRider = await findBestFreeRider(prisma, storeId);

  const updateData = {
    AssignmentMode: 'AUTO',
    AssignedAt: new Date()
  };
  if (bestPicker) {
    updateData.PickerStaffID = bestPicker.staff.StaffID;
    updateData.PickerUserID = bestPicker.user.UserID;
  }
  if (bestRider) {
    updateData.RiderID = bestRider.rider.RiderID;
    updateData.RiderUserID = bestRider.rider.UserID;
    updateData.Status = 'PICKUP_ASSIGNED';
  }

  const updated = await prisma.orderReturns.update({
    where: { ReturnID: ret.ReturnID },
    data: updateData
  });

  if (bestRider) {
    notifyRiderApp(bestRider.rider.RiderID, {
      event: 'return:assigned',
      returnId: ret.ReturnID,
      orderId: ret.OrderID,
      message: `New Return Pickup #RET-${String(ret.ReturnID).padStart(5, '0')} assigned!`
    }).catch(() => {});
  }
  if (bestPicker) {
    notifyWmsPicker(bestPicker.user.UserID, {
      event: 'return:assigned',
      returnId: ret.ReturnID,
      orderId: ret.OrderID,
      message: `Return Inspection #RET-${String(ret.ReturnID).padStart(5, '0')} assigned!`
    }).catch(() => {});
  }

  return {
    assigned: Boolean(bestPicker || bestRider),
    returnRecord: updated,
    picker: bestPicker ? `${bestPicker.user.UserNameFirst} ${bestPicker.user.UserNameLast || ''}`.trim() : null,
    rider: bestRider ? `${bestRider.user?.UserNameFirst || 'Rider'} ${bestRider.user?.UserNameLast || ''}`.trim() : null
  };
}

module.exports = {
  getAssignmentMode,
  autoAssignOrderIfEnabled,
  autoAssignOrder,
  autoAssignPickerForOrder,
  autoAssignReturnActors,
  findBestFreePicker,
  findBestFreeRider,
  notifyWmsPicker,
  notifyRiderApp
};
