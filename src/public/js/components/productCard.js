window.AlifComponents = window.AlifComponents || {};

window.AlifComponents.ProductCard = {
  template: '#tpl-product-card',
  props: {
    product: { type: Object, required: true }
  },
  setup(props) {
    const store = Vuex.useStore();
    const router = VueRouter.useRouter();

    const serviceable = Vue.computed(() => store.getters.isServiceable);
    const qtyInCart = Vue.computed(() => store.getters.itemQtyInCart(props.product.variantID));
    const isLowStock = Vue.computed(() => props.product.stockQty >= 1 && props.product.stockQty <= 5);
    const isOutOfStock = Vue.computed(() => props.product.stockQty <= 0);

    function openDetail() {
      const catId = props.product.categoryID || 1;
      router.push(`/category/${catId}/items/item/${props.product.productID}`);
    }

    function add() {
      if (!serviceable.value || isOutOfStock.value) return;
      store.dispatch('addToCart', props.product);
    }

    function decrement() {
      store.dispatch('decrementCart', props.product.variantID);
    }

    return { serviceable, qtyInCart, isLowStock, isOutOfStock, openDetail, add, decrement };
  }
};
