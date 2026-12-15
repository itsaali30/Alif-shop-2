window.AlifPages = window.AlifPages || {};

window.AlifPages.PaymentStatus = {
  template: '#tpl-payment-status',
  setup() {
    const store = Vuex.useStore();
    const route = VueRouter.useRoute();
    const orderId = Vue.computed(() => parseInt(route.params.orderId, 10));
    const paymentId = Vue.computed(() => parseInt(route.params.paymentId, 10));

    const loading = Vue.ref(true);
    const result = Vue.ref(null);
    const error = Vue.ref('');

    async function verifyAndCommit() {
      loading.value = true;
      error.value = '';
      try {
        const data = await window.AlifGraphQL.request(
          `mutation ConfirmPay($orderID: Int!, $paymentID: Int!, $status: String) {
            confirmPayment(orderID: $orderID, paymentID: $paymentID, status: $status) {
              success orderID paymentID status paymentStatus deliveryCode message kafkaPublished
            }
          }`,
          { orderID: orderId.value, paymentID: paymentId.value, status: 'SUCCESS' }
        );
        result.value = data.confirmPayment;
        if (data.confirmPayment.success) {
          store.dispatch('clearCart');
        }
      } catch (err) {
        error.value = err.message;
      } finally {
        loading.value = false;
      }
    }

    Vue.onMounted(() => verifyAndCommit());

    return { orderId, paymentId, loading, result, error };
  }
};
