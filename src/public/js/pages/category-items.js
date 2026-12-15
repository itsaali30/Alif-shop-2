window.AlifPages = window.AlifPages || {};

window.AlifPages.CategoryItems = {
  template: '#tpl-category-items',
  setup() {
    const store = Vuex.useStore();
    const route = VueRouter.useRoute();
    const loading = Vue.ref(true);
    const products = Vue.ref([]);
    const categoryName = Vue.ref('Category');
    const inStockOnly = Vue.ref(false);

    const categoryId = Vue.computed(() => parseInt(route.params.id, 10));
    const warehouseId = Vue.computed(() => store.getters.activeWarehouseId);
    const filteredProducts = Vue.computed(() => {
      if (!inStockOnly.value) return products.value;
      return products.value.filter((p) => p.stockQty > 0);
    });

    async function loadItems() {
      loading.value = true;
      try {
        const data = await window.AlifGraphQL.request(
          `query CategoryItems($warehouseID: Int!, $categoryID: Int!) {
            categories(warehouseID: $warehouseID) { categoryID name }
            products(warehouseID: $warehouseID, categoryID: $categoryID) {
              productID categoryID categoryName name description imageUrl
              variantID unit mrp salePrice discountPercent stockQty warehouseID
            }
          }`,
          { warehouseID: warehouseId.value, categoryID: categoryId.value }
        );
        const cat = (data.categories || []).find((c) => c.categoryID === categoryId.value);
        categoryName.value = cat ? cat.name : `Category #${categoryId.value}`;
        products.value = data.products || [];
      } finally {
        loading.value = false;
      }
    }

    Vue.watch([warehouseId, categoryId], () => loadItems());
    Vue.onMounted(() => loadItems());

    return { loading, products, filteredProducts, categoryName, categoryId, warehouseId, inStockOnly };
  }
};
