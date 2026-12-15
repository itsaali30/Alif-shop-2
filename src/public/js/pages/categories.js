window.AlifPages = window.AlifPages || {};

window.AlifPages.Categories = {
  template: '#tpl-categories',
  setup() {
    const store = Vuex.useStore();
    const loading = Vue.ref(true);
    const categories = Vue.ref([]);
    const warehouseId = Vue.computed(() => store.getters.activeWarehouseId);

    async function loadCategories() {
      loading.value = true;
      try {
        const data = await window.AlifGraphQL.request(
          `query GetCategories($warehouseID: Int!) {
            categories(warehouseID: $warehouseID) {
              categoryID name imageUrl productCount inStockCount
            }
          }`,
          { warehouseID: warehouseId.value }
        );
        categories.value = data.categories || [];
      } finally {
        loading.value = false;
      }
    }

    Vue.watch(warehouseId, () => loadCategories());
    Vue.onMounted(() => loadCategories());

    return { loading, categories, warehouseId };
  }
};
