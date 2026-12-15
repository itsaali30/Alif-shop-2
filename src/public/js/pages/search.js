window.AlifPages = window.AlifPages || {};

window.AlifPages.Search = {
  template: '#tpl-search',
  setup() {
    const store = Vuex.useStore();
    const route = VueRouter.useRoute();
    const router = VueRouter.useRouter();
    const queryText = Vue.ref(route.query.q || '');
    const results = Vue.ref([]);
    const suggestions = Vue.ref([]);
    const loading = Vue.ref(false);
    let debounceTimer = null;

    const warehouseId = Vue.computed(() => store.getters.activeWarehouseId);

    async function runSearch() {
      loading.value = true;
      try {
        const data = await window.AlifGraphQL.request(
          `query SearchProducts($warehouseID: Int!, $query: String) {
            products(warehouseID: $warehouseID, query: $query) {
              productID categoryID categoryName name description imageUrl
              variantID unit mrp salePrice discountPercent stockQty warehouseID
            }
          }`,
          { warehouseID: warehouseId.value, query: queryText.value }
        );
        results.value = data.products || [];
      } finally {
        loading.value = false;
      }
    }

    async function fetchAutocomplete() {
      const q = queryText.value.trim();
      if (!q) {
        suggestions.value = [];
        return;
      }
      try {
        const data = await window.AlifGraphQL.request(
          `query Suggest($warehouseID: Int!, $query: String!) {
            searchSuggestions(warehouseID: $warehouseID, query: $query) {
              productID categoryID name unit salePrice stockQty imageUrl
            }
          }`,
          { warehouseID: warehouseId.value, query: q }
        );
        suggestions.value = data.searchSuggestions || [];
      } catch (err) {}
    }

    function onInput() {
      clearTimeout(debounceTimer);
      debounceTimer = setTimeout(() => {
        fetchAutocomplete();
        runSearch();
      }, 220);
    }

    function pickSuggestion(item) {
      queryText.value = item.name;
      suggestions.value = [];
      router.replace({ path: '/search', query: { q: item.name } });
      runSearch();
    }

    Vue.watch(() => route.query.q, (val) => {
      queryText.value = val || '';
      runSearch();
    });
    Vue.watch(warehouseId, () => runSearch());
    Vue.onMounted(() => runSearch());

    return { queryText, results, suggestions, loading, warehouseId, onInput, runSearch, pickSuggestion };
  }
};
