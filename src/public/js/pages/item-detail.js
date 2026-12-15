window.AlifPages = window.AlifPages || {};

window.AlifPages.ItemDetail = {
  template: '#tpl-item-detail',
  setup() {
    const store = Vuex.useStore();
    const route = VueRouter.useRoute();
    const router = VueRouter.useRouter();
    const loading = Vue.ref(true);
    const product = Vue.ref(null);
    const selectedVariant = Vue.ref(null);
    const activePhotoIdx = Vue.ref(0);
    const showThumbnails = Vue.ref(false);

    const warehouseId = Vue.computed(() => store.getters.activeWarehouseId);
    const serviceable = Vue.computed(() => store.getters.isServiceable);
    const itemId = Vue.computed(() => parseInt(route.params.itemId || route.params.id, 10));

    const activeVariant = Vue.computed(() => {
      if (selectedVariant.value) return selectedVariant.value;
      if (product.value && product.value.variants && product.value.variants.length) {
        return product.value.variants[0];
      }
      return product.value;
    });

    const galleryImages = Vue.computed(() => {
      const list = [];
      const pushImg = (u) => {
        if (u && typeof u === 'string' && !list.includes(u)) list.push(u);
      };
      if (activeVariant.value) {
        if (Array.isArray(activeVariant.value.images)) activeVariant.value.images.forEach(pushImg);
        pushImg(activeVariant.value.imageUrl);
      }
      if (list.length === 0 && product.value) {
        if (Array.isArray(product.value.images)) product.value.images.forEach(pushImg);
        pushImg(product.value.imageUrl);
      }
      return list.length > 0 ? list : ['https://placehold.co/320x320?text=Product'];
    });

    const currentPhoto = Vue.computed(() => galleryImages.value[activePhotoIdx.value] || galleryImages.value[0]);

    const activeStock = Vue.computed(() => (activeVariant.value ? activeVariant.value.stockQty : 0));
    const qtyInCart = Vue.computed(() =>
      activeVariant.value ? store.getters.itemQtyInCart(activeVariant.value.variantID) : 0
    );

    async function loadProduct() {
      loading.value = true;
      try {
        const data = await window.AlifGraphQL.request(
          `query GetProduct($productID: Int!, $warehouseID: Int!) {
            product(productID: $productID, warehouseID: $warehouseID) {
              productID categoryID categoryName name description imageUrl images taxRate
              variantID sku unit mrp salePrice discountPercent stockQty warehouseID
              nutritionSpecs
              variants {
                variantID productID sku unit baseUnit conversionFactor mrp salePrice discountPercent imageUrl images stockQty baseStockQty
              }
            }
          }`,
          { productID: itemId.value, warehouseID: warehouseId.value }
        );
        if (!data.product) {
          router.replace('/404');
          return;
        }
        product.value = data.product;
        selectedVariant.value = data.product.variants[0] || null;
        activePhotoIdx.value = 0;
      } finally {
        loading.value = false;
      }
    }

    function selectVariant(v) {
      selectedVariant.value = v;
      activePhotoIdx.value = 0;
    }

    function prevPhoto() {
      const len = galleryImages.value.length;
      if (len <= 1) return;
      activePhotoIdx.value = (activePhotoIdx.value - 1 + len) % len;
    }

    function nextPhoto() {
      const len = galleryImages.value.length;
      if (len <= 1) return;
      activePhotoIdx.value = (activePhotoIdx.value + 1) % len;
    }

    function addActive() {
      if (!product.value || !activeVariant.value || !serviceable.value || activeStock.value <= 0) return;
      store.dispatch('addToCart', {
        productID: product.value.productID,
        variantID: activeVariant.value.variantID,
        name: product.value.name,
        unit: activeVariant.value.unit,
        salePrice: activeVariant.value.salePrice,
        mrp: activeVariant.value.mrp,
        imageUrl: currentPhoto.value || activeVariant.value.imageUrl || product.value.imageUrl,
        stockQty: activeVariant.value.stockQty
      });
    }

    function decActive() {
      if (!activeVariant.value) return;
      store.dispatch('decrementCart', activeVariant.value.variantID);
    }

    Vue.watch([warehouseId, itemId], () => loadProduct());
    Vue.onMounted(() => loadProduct());

    return {
      loading,
      product,
      selectedVariant,
      activeVariant,
      galleryImages,
      activePhotoIdx,
      showThumbnails,
      currentPhoto,
      selectVariant,
      prevPhoto,
      nextPhoto,
      activeStock,
      qtyInCart,
      serviceable,
      warehouseId,
      addActive,
      decActive
    };
  }
};
