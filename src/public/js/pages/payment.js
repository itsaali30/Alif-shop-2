window.AlifPages = window.AlifPages || {};

window.AlifPages.Payment = {
  template: '#tpl-payment',
  setup() {
    const store = Vuex.useStore();
    const route = VueRouter.useRoute();
    const router = VueRouter.useRouter();
    const orderId = Vue.computed(() => parseInt(route.params.id, 10));
    const customerId = Vue.computed(() => store.getters.customerId);

    const order = Vue.ref(null);
    const walletBalance = Vue.ref(0);
    const selectedMethod = Vue.ref('UPI');
    const lockTtl = Vue.ref(300);
    const lockActive = Vue.ref(false);
    const loading = Vue.ref(true);
    const paying = Vue.ref(false);
    const error = Vue.ref('');
    let timer = null;

    const formattedTimer = Vue.computed(() => {
      const m = Math.floor(lockTtl.value / 60);
      const s = lockTtl.value % 60;
      return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
    });

    async function loadOrderAndLock() {
      loading.value = true;
      error.value = '';
      try {
        const data = await window.AlifGraphQL.request(
          `query PaymentOrder($orderID: Int!, $customerID: Int!) {
            order(orderID: $orderID) {
              orderID orderNo warehouseID warehouseName finalAmount status paymentStatus lockTtlSeconds
              items { orderItemID name qty price subtotal unit }
            }
            wallet(customerID: $customerID) { balance }
          }`,
          { orderID: orderId.value, customerID: customerId.value }
        );
        if (!data.order) {
          router.replace('/404');
          return;
        }
        order.value = data.order;
        walletBalance.value = data.wallet ? data.wallet.balance : 0;

        if (data.order.lockTtlSeconds > 0) {
          lockTtl.value = data.order.lockTtlSeconds;
          lockActive.value = true;
        }
      } catch (err) {
        error.value = err.message;
      } finally {
        loading.value = false;
      }
    }

    async function startPayment() {
      paying.value = true;
      error.value = '';
      try {
        const data = await window.AlifGraphQL.request(
          `mutation InitPayment($orderID: Int!, $paymentMethod: String!) {
            initiatePaymentLock(orderID: $orderID, paymentMethod: $paymentMethod) {
              orderID paymentID lockTtlSeconds expiresAt amount paymentMethod
            }
          }`,
          { orderID: orderId.value, paymentMethod: selectedMethod.value }
        );
        const init = data.initiatePaymentLock;
        lockTtl.value = init.lockTtlSeconds;
        lockActive.value = true;
        router.push(`/buynow/order/${init.orderID}/payment/${init.paymentID}`);
      } catch (err) {
        error.value = err.message;
      } finally {
        paying.value = false;
      }
    }

    Vue.onMounted(() => {
      loadOrderAndLock();
      timer = setInterval(() => {
        if (lockActive.value && lockTtl.value > 0) lockTtl.value -= 1;
      }, 1000);
    });

    Vue.onUnmounted(() => clearInterval(timer));

    return {
      orderId,
      order,
      walletBalance,
      selectedMethod,
      lockTtl,
      lockActive,
      formattedTimer,
      loading,
      paying,
      error,
      startPayment
    };
  }
};
