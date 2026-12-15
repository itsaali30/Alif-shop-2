window.AlifPages = window.AlifPages || {};

window.AlifPages.OrderItems = {
  template: '#tpl-order-items',
  setup() {
    const route = VueRouter.useRoute();
    const router = VueRouter.useRouter();
    const orderId = Vue.computed(() => parseInt(route.params.id, 10));
    const loading = Vue.ref(true);
    const order = Vue.ref(null);

    async function loadItems() {
      loading.value = true;
      try {
        const data = await window.AlifGraphQL.request(
          `query OrderItems($orderID: Int!) {
            order(orderID: $orderID) {
              orderID orderNo warehouseID warehouseName finalAmount status
              items { orderItemID variantID productID name unit imageUrl qty price subtotal status }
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

    Vue.onMounted(() => loadItems());

    return { orderId, loading, order };
  }
};
