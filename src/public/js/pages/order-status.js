window.AlifPages = window.AlifPages || {};

window.AlifPages.OrderStatus = {
  template: '#tpl-order-status',
  setup() {
    const store = Vuex.useStore();
    const route = VueRouter.useRoute();
    const orderId = Vue.computed(() => parseInt(route.params.id, 10));

    const order = Vue.ref(null);
    const tracking = Vue.ref({
      stage: 'PLACED',
      stageIndex: 0,
      statusLabel: 'Order Placed',
      countdownSeconds: 600,
      warehouseName: 'Chanchalguda Dark Store',
      deliveryCode: null,
      dispatchBinId: null,
      rider: null,
      history: []
    });
    const viaKafka = Vue.ref(false);
    const streamConnected = Vue.ref(false);
    let eventSource = null;
    let countdownTick = null;
    let fallbackPoll = null;

    const stages = [
      { key: 'PLACED', label: 'Placed', icon: 'fas fa-receipt' },
      { key: 'PACKING', label: 'Pick & Bin', icon: 'fas fa-box-open' },
      { key: 'ON_THE_WAY', label: 'Out for Delivery', icon: 'fas fa-motorcycle' },
      { key: 'DELIVERED', label: 'Delivered', icon: 'fas fa-check-circle' }
    ];

    const formattedCountdown = Vue.computed(() => {
      const sec = Math.max(0, tracking.value.countdownSeconds || 0);
      const mins = Math.floor(sec / 60);
      const rem = sec % 60;
      return `${String(mins).padStart(2, '0')}:${String(rem).padStart(2, '0')}`;
    });

    const progressPercent = Vue.computed(() => {
      return Math.min(100, Math.round(((tracking.value.stageIndex + 1) / 4) * 100));
    });

    const visibleDeliveryCode = Vue.computed(() => {
      const st = String(tracking.value.stage || order.value?.status || '').toUpperCase();
      if (['DELIVERED', 'CANCELLED', 'RETURNED', 'PENDING_PAYMENT', 'PAYMENT_FAILED'].includes(st)) {
        return null;
      }
      return tracking.value.deliveryCode || order.value?.deliveryCode || null;
    });

    async function loadOrderInfo() {
      try {
        const data = await window.AlifGraphQL.request(
          `query OrderTrackInfo($orderID: Int!) {
            order(orderID: $orderID) {
              orderID orderNo warehouseID warehouseName warehouseLat warehouseLng finalAmount status orderType dispatchBinId deliveryTimeEstimate deliveryCode
              address { addressLine1 area city lat lng }
              items { name qty unit imageUrl }
            }
          }`,
          { orderID: orderId.value }
        );
        order.value = data.order;
        if (data.order) {
          if (!tracking.value.deliveryCode && data.order.deliveryCode) {
            tracking.value.deliveryCode = data.order.deliveryCode;
          }
          if (data.order.status) {
            tracking.value.stage = data.order.status;
          }
        }
      } catch (err) {}
    }

    async function pollLiveStatus() {
      try {
        const res = await fetch(`/api/orders/${orderId.value}/live`);
        if (!res.ok) return;
        const json = await res.json();
        if (json.success) {
          tracking.value.stage = json.status;
          tracking.value.deliveryCode = json.deliveryCode;
          tracking.value.dispatchBinId = json.dispatchBinId;
          if (json.history && json.history.length) {
            tracking.value.history = json.history;
          }
          if (order.value) {
            order.value.status = json.status;
            order.value.deliveryCode = json.deliveryCode;
          }
        }
      } catch (e) {}
    }

    function connectKafkaStream() {
      if (eventSource) eventSource.close();
      eventSource = new EventSource(`/api/tracking/stream/${orderId.value}`);
      eventSource.onopen = () => {
        streamConnected.value = true;
      };
      eventSource.onmessage = (evt) => {
        try {
          const payload = JSON.parse(evt.data);
          viaKafka.value = Boolean(payload.viaKafka);
          if (payload.data) {
            tracking.value = { ...tracking.value, ...payload.data };
            if (order.value && payload.data.stage) {
              order.value.status = payload.data.stage;
            }
            store.commit('SET_TRACKING_SNAPSHOT', {
              orderId: orderId.value,
              data: payload.data,
              connected: true
            });
          }
        } catch (err) {}
      };
      eventSource.onerror = () => {
        streamConnected.value = false;
      };
    }

    async function replayKafkaSimulation() {
      await fetch(`/api/tracking/simulate/${orderId.value}`, { method: 'POST' });
    }

    Vue.onMounted(() => {
      loadOrderInfo();
      pollLiveStatus();
      connectKafkaStream();
      countdownTick = setInterval(() => {
        if (tracking.value.stageIndex < 3 && tracking.value.countdownSeconds > 0) {
          tracking.value.countdownSeconds -= 1;
        }
      }, 1000);
      fallbackPoll = setInterval(pollLiveStatus, 4000);
    });

    Vue.onUnmounted(() => {
      if (eventSource) eventSource.close();
      clearInterval(countdownTick);
      clearInterval(fallbackPoll);
    });

    return {
      orderId,
      order,
      tracking,
      visibleDeliveryCode,
      stages,
      viaKafka,
      streamConnected,
      formattedCountdown,
      progressPercent,
      replayKafkaSimulation
    };
  }
};
