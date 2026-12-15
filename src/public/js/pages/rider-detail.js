window.AlifPages = window.AlifPages || {};

window.AlifPages.RiderDetail = {
  template: '#tpl-rider-detail',
  setup() {
    const store = Vuex.useStore();
    const route = VueRouter.useRoute();
    const orderId = Vue.computed(() => parseInt(route.params.id, 10));
    const viaKafka = Vue.ref(false);
    const streamConnected = Vue.ref(false);
    const order = Vue.ref(null);
    const tracking = Vue.ref({
      stage: 'ON_THE_WAY',
      countdownSeconds: 300,
      warehouseLat: 17.3841,
      warehouseLng: 78.4564,
      warehouseName: 'Chanchalguda Dark Store',
      customerLat: 17.3890,
      customerLng: 78.4620,
      customerAddress: 'Chanchalguda, Hyderabad',
      deliveryCode: null,
      rider: {
        name: 'Imran Khan',
        phone: '+91 98490 11223',
        bikePlate: 'TS-09-EL-4410',
        rating: 4.9,
        lat: 17.3865,
        lng: 78.4590,
        speedKmh: 28,
        distanceRemainingKm: 0.9,
        etaSeconds: 240
      }
    });
    let eventSource = null;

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
          `query RiderOrderInfo($orderID: Int!) {
            order(orderID: $orderID) {
              orderID orderNo warehouseName warehouseLat warehouseLng status deliveryCode
              address { addressLine1 area city lat lng }
            }
          }`,
          { orderID: orderId.value }
        );
        if (data.order) {
          order.value = data.order;
          tracking.value = {
            ...tracking.value,
            warehouseLat: data.order.warehouseLat ?? tracking.value.warehouseLat,
            warehouseLng: data.order.warehouseLng ?? tracking.value.warehouseLng,
            warehouseName: data.order.warehouseName || tracking.value.warehouseName,
            customerLat: data.order.address?.lat ?? tracking.value.customerLat,
            customerLng: data.order.address?.lng ?? tracking.value.customerLng,
            customerAddress: data.order.address
              ? `${data.order.address.addressLine1}${data.order.address.area ? ', ' + data.order.address.area : ''}`
              : tracking.value.customerAddress,
            deliveryCode: data.order.deliveryCode
          };
        }
      } catch (err) {}
    }

    function connectRiderStream() {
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
            tracking.value = {
              ...tracking.value,
              ...payload.data,
              rider: payload.data.rider || tracking.value.rider
            };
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

    async function replayTelemetry() {
      await fetch(`/api/tracking/simulate/${orderId.value}`, { method: 'POST' });
    }

    Vue.onMounted(() => {
      loadOrderInfo();
      connectRiderStream();
    });
    Vue.onUnmounted(() => {
      if (eventSource) eventSource.close();
    });

    return { orderId, order, viaKafka, streamConnected, tracking, visibleDeliveryCode, replayTelemetry };
  }
};
