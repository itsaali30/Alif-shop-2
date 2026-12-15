window.AlifPages = window.AlifPages || {};

window.AlifPages.ReplacementItem = {
  template: '#tpl-replacement-item',
  setup() {
    const store = Vuex.useStore();
    const route = VueRouter.useRoute();
    const router = VueRouter.useRouter();
    const orderId = Vue.computed(() => parseInt(route.params.id, 10));
    const warehouseId = Vue.computed(() => store.getters.activeWarehouseId);
    const draft = Vue.computed(() => store.state.replacementDraft);

    const loading = Vue.ref(true);
    const eligibility = Vue.ref(null);
    const processing = Vue.ref(false);
    const refundDone = Vue.ref(null);
    const error = Vue.ref('');

    async function checkEligibility() {
      loading.value = true;
      error.value = '';
      try {
        let orderItemId = draft.value && draft.value.orderId === orderId.value ? draft.value.orderItemId : null;
        if (!orderItemId) {
          const ordData = await window.AlifGraphQL.request(
            `query OrdFirstItem($orderID: Int!) { order(orderID: $orderID) { items { orderItemID } } }`,
            { orderID: orderId.value }
          );
          orderItemId = ordData.order?.items?.[0]?.orderItemID;
        }
        if (!orderItemId) throw new Error('No order item found for replacement');

        const data = await window.AlifGraphQL.request(
          `query RepElig($orderID: Int!, $orderItemID: Int!, $warehouseID: Int!) {
            replacementEligibility(orderID: $orderID, orderItemID: $orderItemID, warehouseID: $warehouseID) {
              eligible orderID orderItemID variantID itemName itemPrice qty warehouseID liveStockQty recommendedResolution reasonNote
            }
          }`,
          { orderID: orderId.value, orderItemID: orderItemId, warehouseID: warehouseId.value }
        );
        eligibility.value = data.replacementEligibility;
      } catch (err) {
        error.value = err.message;
      } finally {
        loading.value = false;
      }
    }

    async function confirmChoice(resolutionType) {
      processing.value = true;
      error.value = '';
      try {
        let replacementId = draft.value && draft.value.replacementId;
        if (!replacementId && eligibility.value) {
          const sub = await window.AlifGraphQL.request(
            `mutation AutoSub($orderID: Int!, $orderItemID: Int!, $customerID: Int!, $warehouseID: Int!, $reason: String!) {
              submitReplacement(orderID: $orderID, orderItemID: $orderItemID, customerID: $customerID, warehouseID: $warehouseID, reason: $reason) {
                replacementID
              }
            }`,
            {
              orderID: orderId.value,
              orderItemID: eligibility.value.orderItemID,
              customerID: store.getters.customerId,
              warehouseID: warehouseId.value,
              reason: 'Customer requested replacement'
            }
          );
          replacementId = sub.submitReplacement.replacementID;
        }

        const data = await window.AlifGraphQL.request(
          `mutation ConfirmRep($replacementID: Int!, $resolutionType: String!) {
            confirmReplacementResolution(replacementID: $replacementID, resolutionType: $resolutionType) {
              replacementID resolutionType replacementOrderID refundAmount walletBalance status message
            }
          }`,
          { replacementID: replacementId, resolutionType }
        );

        const res = data.confirmReplacementResolution;
        if (res.resolutionType === 'INSTANT_REPLACEMENT' && res.replacementOrderID) {
          router.push(`/orders/order/${orderId.value}/completed/help/replacement/item/order/${res.replacementOrderID}`);
        } else {
          refundDone.value = res;
        }
      } catch (err) {
        error.value = err.message;
      } finally {
        processing.value = false;
      }
    }

    Vue.onMounted(() => checkEligibility());

    return {
      orderId,
      warehouseId,
      draft,
      loading,
      eligibility,
      processing,
      refundDone,
      error,
      confirmChoice
    };
  }
};
