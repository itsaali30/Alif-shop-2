window.AlifPages = window.AlifPages || {};

window.AlifPages.OrderRepeat = {
  template: '#tpl-order-repeat',
  setup() {
    const store = Vuex.useStore();
    const route = VueRouter.useRoute();
    const router = VueRouter.useRouter();
    const orderId = Vue.computed(() => parseInt(route.params.id, 10));
    const warehouseId = Vue.computed(() => store.getters.activeWarehouseId);
    const loading = Vue.ref(true);
    const repeatResult = Vue.ref(null);
    const error = Vue.ref('');

    async function runRepeatCheck() {
      loading.value = true;
      error.value = '';
      try {
        const data = await window.AlifGraphQL.request(
          `mutation RepeatOrder($orderID: Int!, $warehouseID: Int!) {
            repeatOrder(orderID: $orderID, warehouseID: $warehouseID) {
              addedCount unavailableNames
              items { productID variantID name unit imageUrl price mrp approvedQty availableStock }
            }
          }`,
          { orderID: orderId.value, warehouseID: warehouseId.value }
        );
        repeatResult.value = data.repeatOrder;
        if (data.repeatOrder.items.length > 0) {
          store.commit(
            'SET_CART',
            data.repeatOrder.items.map((i) => ({
              productID: i.productID,
              variantID: i.variantID,
              name: i.name,
              unit: i.unit,
              imageUrl: i.imageUrl,
              price: i.price,
              mrp: i.mrp,
              stockQty: i.availableStock,
              qty: i.approvedQty
            }))
          );
          store.dispatch('syncCartToRedis');
        }
      } catch (err) {
        error.value = err.message;
      } finally {
        loading.value = false;
      }
    }

    function goToCart() {
      router.push('/cart');
    }

    Vue.onMounted(() => runRepeatCheck());

    return { orderId, warehouseId, loading, repeatResult, error, goToCart };
  }
};
