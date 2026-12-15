window.AlifPages = window.AlifPages || {};

window.AlifPages.OrdersHistory = {
  template: '#tpl-orders-history',
  setup() {
    const store = Vuex.useStore();
    const customerId = Vue.computed(() => store.getters.customerId);
    const loading = Vue.ref(true);
    const orders = Vue.ref([]);

    async function loadOrders() {
      loading.value = true;
      try {
        const data = await window.AlifGraphQL.request(
          `query OrdersHistory($customerID: Int!) {
            orders(customerID: $customerID) {
              orderID orderNo warehouseID warehouseName finalAmount status paymentStatus
              paymentMethod deliveryTimeEstimate deliveryCode createdAt itemsCount
              items { orderItemID name qty price unit imageUrl }
            }
          }`,
          { customerID: customerId.value }
        );
        orders.value = data.orders || [];
      } finally {
        loading.value = false;
      }
    }

    Vue.onMounted(() => loadOrders());

    return { loading, orders };
  }
};
