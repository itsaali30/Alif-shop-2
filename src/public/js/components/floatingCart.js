window.AlifComponents = window.AlifComponents || {};

window.AlifComponents.FloatingCart = {
  template: '#tpl-floating-cart',
  setup() {
    const store = Vuex.useStore();
    const route = VueRouter.useRoute();

    const cartCount = Vue.computed(() => store.getters.cartCount);
    const cartSubtotal = Vue.computed(() => store.getters.cartSubtotal.toFixed(2));
    const serviceable = Vue.computed(() => store.getters.isServiceable);
    const hiddenOnRoute = Vue.computed(() => {
      return route.path === '/cart' || route.path.startsWith('/buynow/');
    });

    return { cartCount, cartSubtotal, serviceable, hiddenOnRoute };
  }
};
