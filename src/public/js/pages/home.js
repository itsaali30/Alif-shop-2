window.AlifPages = window.AlifPages || {};

window.AlifPages.Home = {
  template: '#tpl-home',
  setup() {
    const store = Vuex.useStore();
    const router = VueRouter.useRouter();
    const loading = Vue.ref(true);
    const categories = Vue.ref([]);
    const products = Vue.ref([]);
    const quickQuery = Vue.ref('');
    const error = Vue.ref('');

    const warehouseId = Vue.computed(() => store.getters.activeWarehouseId);
    const activeWarehouse = Vue.computed(() => store.state.location.activeWarehouse);
    const distanceKm = Vue.computed(() => store.state.location.distanceKm);
    const serviceable = Vue.computed(() => store.getters.isServiceable);

    async function loadHomeData() {
      loading.value = true;
      error.value = '';
      try {
        // Resolve nearest warehouse <= 3.1km if not yet resolved
        if (!store.state.location.activeWarehouse) {
          await store.dispatch('resolveWarehouseByCoords', {
            lat: store.state.location.lat,
            lng: store.state.location.lng
          });
        }
        const data = await window.AlifGraphQL.request(
          `query HomeData($warehouseID: Int!) {
            categories(warehouseID: $warehouseID) {
              categoryID name imageUrl productCount inStockCount
            }
            products(warehouseID: $warehouseID) {
              productID categoryID categoryName name description imageUrl
              variantID unit mrp salePrice discountPercent stockQty warehouseID
            }
          }`,
          { warehouseID: warehouseId.value }
        );
        categories.value = data.categories || [];
        products.value = data.products || [];
      } catch (err) {
        error.value = err.message;
      } finally {
        loading.value = false;
      }
    }

    function goSearch() {
      router.push({ path: '/search', query: quickQuery.value ? { q: quickQuery.value } : {} });
    }

    Vue.watch(warehouseId, () => loadHomeData());
    Vue.onMounted(() => loadHomeData());

    return {
      loading,
      categories,
      products,
      quickQuery,
      error,
      warehouseId,
      activeWarehouse,
      distanceKm,
      serviceable,
      goSearch,
      loadHomeData
    };
  }
};
