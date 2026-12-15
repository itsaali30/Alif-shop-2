window.AlifPages = window.AlifPages || {};

window.AlifPages.ReplacementOrder = {
  template: '#tpl-replacement-order',
  setup() {
    const route = VueRouter.useRoute();
    const originalOrderId = Vue.computed(() => parseInt(route.params.orderId, 10));
    const replacementOrderId = Vue.computed(() => parseInt(route.params.replacementOrderId, 10));

    const viaKafka = Vue.ref(false);
    const order = Vue.ref(null);
    const tracking = Vue.ref({
      stage: 'PLACED',
      stageIndex: 0,
      statusLabel: 'Zero-Cost Replacement Dispatched',
      countdownSeconds: 600,
      deliveryCode: null,
      rider: null
    });
    const replacementInfo = Vue.ref(null);
    let eventSource = null;

    const visibleDeliveryCode = Vue.computed(() => {
      const st = String(tracking.value.stage || order.value?.status || '').toUpperCase();
      if (['DELIVERED', 'CANCELLED', 'RETURNED', 'PENDING_PAYMENT', 'PAYMENT_FAILED'].includes(st)) {
        return null;
      }
      return tracking.value.deliveryCode || order.value?.deliveryCode || null;
    });

    async function loadReplacementMeta() {
      try {
        const data = await window.AlifGraphQL.request(
          `query RepMeta($orderID: Int!) {
            replacementByOrder(orderID: $orderID) {
              replacementID itemName reason photoProofUrl resolutionType status replacementOrderID
            }
            order(orderID: $orderID) {
              orderID status deliveryCode warehouseName warehouseLat warehouseLng
              address { addressLine1 area city lat lng }
            }
          }`,
          { orderID: replacementOrderId.value }
        );
        replacementInfo.value = data.replacementByOrder;
        order.value = data.order;
      } catch (err) {}
    }

    function connectStream() {
      eventSource = new EventSource(`/api/tracking/stream/${replacementOrderId.value}`);
      eventSource.onmessage = (evt) => {
        try {
          const payload = JSON.parse(evt.data);
          viaKafka.value = Boolean(payload.viaKafka);
          if (payload.data) tracking.value = { ...tracking.value, ...payload.data };
        } catch (err) {}
      };
    }

    Vue.onMounted(() => {
      loadReplacementMeta();
      connectStream();
    });

    Vue.onUnmounted(() => {
      if (eventSource) eventSource.close();
    });

    return { originalOrderId, replacementOrderId, viaKafka, order, tracking, visibleDeliveryCode, replacementInfo };
  }
};
