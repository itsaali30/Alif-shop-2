window.AlifPages = window.AlifPages || {};

window.AlifPages.ReturnOrder = {
  template: '#tpl-return-order',
  setup() {
    const store = Vuex.useStore();
    const route = VueRouter.useRoute();
    const orderId = Vue.computed(() => parseInt(route.params.id, 10));
    const customerId = Vue.computed(() => store.getters.customerId);

    const loading = Vue.ref(true);
    const submitting = Vue.ref(false);
    const error = Vue.ref('');
    const order = Vue.ref(null);
    const selectedItems = Vue.ref([]);
    const reason = Vue.ref('Damaged or quality issue');
    const resolutionType = Vue.ref('WALLET_REFUND');
    const returnResult = Vue.ref(null);
    const existingReturns = Vue.ref([]);

    async function loadData() {
      loading.value = true;
      error.value = '';
      try {
        const data = await window.AlifGraphQL.request(
          `query LoadOrderForReturn($orderID: Int!, $customerID: Int!) {
            order(orderID: $orderID) {
              orderID orderNo status finalAmount
              items { orderItemID name unit imageUrl qty price subtotal }
            }
            customerReturns(customerID: $customerID) {
              returnID returnNo orderID status pickupCode resolutionType totalRefundAmount riderName pickerName createdAt
              items { returnItemID name qty price }
            }
          }`,
          { orderID: orderId.value, customerID: customerId.value }
        );
        order.value = data.order;
        if (data.order && data.order.items) {
          selectedItems.value = data.order.items.map((it) => ({
            ...it,
            selected: true,
            returnQty: it.qty
          }));
        }
        existingReturns.value = (data.customerReturns || []).filter((r) => r.orderID === orderId.value);
      } catch (err) {
        error.value = err.message;
      } finally {
        loading.value = false;
      }
    }

    async function submitReturn() {
      const chosen = selectedItems.value.filter((i) => i.selected && i.returnQty > 0);
      if (chosen.length === 0) {
        error.value = 'Please select at least one item to return.';
        return;
      }
      submitting.value = true;
      error.value = '';
      try {
        const data = await window.AlifGraphQL.request(
          `mutation SubmitReturn($orderID: Int!, $customerID: Int!, $reason: String!, $resolutionType: String, $items: [ReturnItemInput!]) {
            submitOrderReturn(orderID: $orderID, customerID: $customerID, reason: $reason, resolutionType: $resolutionType, items: $items) {
              returnID returnNo status pickupCode totalRefundAmount message
            }
          }`,
          {
            orderID: orderId.value,
            customerID: customerId.value,
            reason: reason.value,
            resolutionType: resolutionType.value,
            items: chosen.map((c) => ({
              orderItemID: c.orderItemID,
              qty: Math.min(c.returnQty, c.qty),
              reason: reason.value
            }))
          }
        );
        returnResult.value = data.submitOrderReturn;
        await loadData();
      } catch (err) {
        error.value = err.message;
      } finally {
        submitting.value = false;
      }
    }

    Vue.onMounted(() => loadData());

    return {
      orderId,
      loading,
      submitting,
      error,
      order,
      selectedItems,
      reason,
      resolutionType,
      returnResult,
      existingReturns,
      submitReturn
    };
  }
};
