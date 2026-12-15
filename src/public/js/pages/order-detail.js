window.AlifPages = window.AlifPages || {};

window.AlifPages.OrderDetail = {
  template: '#tpl-order-detail',
  setup() {
    const route = VueRouter.useRoute();
    const router = VueRouter.useRouter();
    const orderId = Vue.computed(() => parseInt(route.params.id, 10));
    const loading = Vue.ref(true);
    const order = Vue.ref(null);

    const visibleDeliveryCode = Vue.computed(() => {
      if (!order.value) return null;
      const st = String(order.value.status || '').toUpperCase();
      if (['DELIVERED', 'CANCELLED', 'RETURNED', 'PENDING_PAYMENT', 'PAYMENT_FAILED'].includes(st)) {
        return null;
      }
      return order.value.deliveryCode || null;
    });

    async function loadOrder() {
      loading.value = true;
      try {
        const data = await window.AlifGraphQL.request(
          `query OrderDetail($orderID: Int!) {
            order(orderID: $orderID) {
              orderID orderNo warehouseID warehouseName warehouseLat warehouseLng totalMRP totalDiscount tax deliveryFee finalAmount
              status paymentStatus paymentMethod deliveryTimeEstimate deliveryCode createdAt
              address { label addressLine1 area city lat lng distanceKm }
              items { orderItemID variantID name unit imageUrl qty price subtotal }
            }
          }`,
          { orderID: orderId.value }
        );
        if (!data.order) {
          router.replace('/404');
          return;
        }
        order.value = data.order;
      } finally {
        loading.value = false;
      }
    }

    Vue.onMounted(() => loadOrder());

    return { orderId, loading, order, visibleDeliveryCode };
  }
};
