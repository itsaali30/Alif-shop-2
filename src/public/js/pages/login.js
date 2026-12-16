window.AlifPages = window.AlifPages || {};

window.AlifPages.Login = {
  template: '#tpl-login',
  setup() {
    const store = Vuex.useStore();
    const router = VueRouter.useRouter();
    const identifier = Vue.ref('rafiq@alifmart.in');
    const password = Vue.ref('password123');
    const loading = Vue.ref(false);
    const error = Vue.ref('');

    async function submitLogin() {
      loading.value = true;
      error.value = '';
      try {
        const guestCart = store.state.cart.items.map((i) => ({
          productID: i.productID,
          variantID: i.variantID,
          qty: i.qty
        }));
        const data = await window.AlifGraphQL.request(
          `mutation Login($identifier: String!, $password: String!, $guestCart: [CartItemInput!]) {
            login(identifier: $identifier, password: $password, guestCart: $guestCart) {
              token
              customer { customerID name email phone avatarUrl defaultWarehouseID }
              addresses { addressID label addressLine1 lat lng isDefault }
              mergedCartItems {
                productID variantID name unit imageUrl price mrp approvedQty availableStock
              }
            }
          }`,
          { identifier: identifier.value, password: password.value, guestCart }
        );
        store.commit('SET_AUTH', data.login);
        if (data.login.mergedCartItems && data.login.mergedCartItems.length > 0) {
          store.commit(
            'SET_CART',
            data.login.mergedCartItems
              .filter((m) => m.approvedQty > 0)
              .map((m) => ({
                productID: m.productID,
                variantID: m.variantID,
                name: m.name,
                unit: m.unit,
                imageUrl: m.imageUrl,
                price: m.price,
                mrp: m.mrp,
                stockQty: m.availableStock,
                qty: m.approvedQty
              }))
          );
        }
        const defAddr = (data.login.addresses || []).find((a) => a.isDefault) || data.login.addresses?.[0];
        if (defAddr && store.state.location.source !== 'gps' && store.state.location.source !== 'manual') {
          await store.dispatch('resolveWarehouseByCoords', {
            lat: defAddr.lat,
            lng: defAddr.lng,
            label: defAddr.label,
            addressLine1: defAddr.addressLine1,
            source: 'address'
          });
        }
        router.push('/home');
      } catch (err) {
        error.value = err.message;
      } finally {
        loading.value = false;
      }
    }

    return { identifier, password, loading, error, submitLogin };
  }
};
