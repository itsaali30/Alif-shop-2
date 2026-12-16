window.AlifPages = window.AlifPages || {};

window.AlifPages.Cart = {
  template: '#tpl-cart',
  setup() {
    const store = Vuex.useStore();
    const router = VueRouter.useRouter();
    const loading = Vue.ref(true);
    const validation = Vue.ref(null);
    const couponCode = Vue.ref('');
    const placing = Vue.ref(false);
    const error = Vue.ref('');

    const warehouseId = Vue.computed(() => store.getters.activeWarehouseId);
    const customerId = Vue.computed(() => store.getters.customerId);
    const serviceable = Vue.computed(() => store.getters.isServiceable);
    const location = Vue.computed(() => store.state.location);
    const cartItems = Vue.computed(() => store.state.cart.items);

    async function validateLiveCart() {
      if (cartItems.value.length === 0) {
        validation.value = null;
        loading.value = false;
        return;
      }
      loading.value = true;
      error.value = '';
      try {
        const data = await window.AlifGraphQL.request(
          `query ValidateCart($warehouseID: Int!, $items: [CartItemInput!]!) {
            validateCart(warehouseID: $warehouseID, items: $items) {
              valid warehouseID subtotal mrpTotal savings deliveryFee handlingFee tax grandTotal issues
              items {
                productID variantID name unit imageUrl price mrp requestedQty approvedQty availableStock lineTotal outOfStock
              }
            }
          }`,
          {
            warehouseID: warehouseId.value,
            items: cartItems.value.map((i) => ({ productID: i.productID, variantID: i.variantID, qty: i.qty }))
          }
        );
        validation.value = data.validateCart;
      } catch (err) {
        error.value = err.message;
      } finally {
        loading.value = false;
      }
    }

    function incItem(item) {
      store.dispatch('addToCart', {
        productID: item.productID,
        variantID: item.variantID,
        name: item.name,
        unit: item.unit,
        salePrice: item.price,
        mrp: item.mrp,
        imageUrl: item.imageUrl,
        stockQty: item.availableStock
      });
    }

    function decItem(item) {
      store.dispatch('decrementCart', item.variantID);
    }

    async function proceedToPayment() {
      if (!serviceable.value) return;
      placing.value = true;
      error.value = '';
      try {
        const data = await window.AlifGraphQL.request(
          `mutation CreateOrder($customerID: Int!, $warehouseID: Int!, $deliveryAddress: String, $lat: Float, $lng: Float, $couponCode: String, $items: [CartItemInput!]!) {
            createOrderFromCart(customerID: $customerID, warehouseID: $warehouseID, deliveryAddress: $deliveryAddress, lat: $lat, lng: $lng, couponCode: $couponCode, items: $items) {
              orderID orderNo finalAmount status
            }
          }`,
          {
            customerID: customerId.value,
            warehouseID: warehouseId.value,
            deliveryAddress: location.value.addressLine1,
            lat: location.value.lat,
            lng: location.value.lng,
            couponCode: couponCode.value,
            items: cartItems.value.map((i) => ({ productID: i.productID, variantID: i.variantID, qty: i.qty }))
          }
        );
        router.push(`/buynow/order/${data.createOrderFromCart.orderID}/payment`);
      } catch (err) {
        error.value = err.message;
      } finally {
        placing.value = false;
      }
    }

    Vue.watch([cartItems, warehouseId], () => validateLiveCart(), { deep: true });
    Vue.onMounted(() => validateLiveCart());

    return {
      loading,
      validation,
      couponCode,
      placing,
      error,
      warehouseId,
      serviceable,
      location,
      cartItems,
      incItem,
      decItem,
      proceedToPayment
    };
  }
};
