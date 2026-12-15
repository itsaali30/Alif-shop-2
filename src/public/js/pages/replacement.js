window.AlifPages = window.AlifPages || {};

window.AlifPages.Replacement = {
  template: '#tpl-replacement',
  setup() {
    const store = Vuex.useStore();
    const route = VueRouter.useRoute();
    const router = VueRouter.useRouter();
    const orderId = Vue.computed(() => parseInt(route.params.id, 10));
    const customerId = Vue.computed(() => store.getters.customerId);
    const warehouseId = Vue.computed(() => store.getters.activeWarehouseId);

    const order = Vue.ref(null);
    const selectedOrderItemId = Vue.ref(null);
    const reason = Vue.ref('Damaged or spilled packaging');
    const photoUrl = Vue.ref('');
    const uploading = Vue.ref(false);
    const submitting = Vue.ref(false);
    const error = Vue.ref('');

    async function loadOrder() {
      const data = await window.AlifGraphQL.request(
        `query LoadOrderForRep($orderID: Int!) {
          order(orderID: $orderID) {
            orderID orderNo warehouseID warehouseName status
            items { orderItemID variantID name unit imageUrl qty price }
          }
        }`,
        { orderID: orderId.value }
      );
      order.value = data.order;
      if (data.order && data.order.items.length > 0) {
        selectedOrderItemId.value = data.order.items[0].orderItemID;
      }
    }

    async function handleFileUpload(evt) {
      const file = evt.target.files && evt.target.files[0];
      if (!file) return;
      uploading.value = true;
      error.value = '';
      try {
        const fd = new FormData();
        fd.append('photo', file);
        const res = await fetch('/api/upload/replacement-proof', { method: 'POST', body: fd });
        const json = await res.json();
        if (!json.success) throw new Error(json.error || 'MinIO upload failed');
        photoUrl.value = json.url;
      } catch (err) {
        error.value = err.message;
      } finally {
        uploading.value = false;
      }
    }

    async function continueToResolution() {
      if (!selectedOrderItemId.value) return;
      submitting.value = true;
      error.value = '';
      try {
        const data = await window.AlifGraphQL.request(
          `mutation SubmitRep($orderID: Int!, $orderItemID: Int!, $customerID: Int!, $warehouseID: Int!, $reason: String!, $photoUrl: String) {
            submitReplacement(orderID: $orderID, orderItemID: $orderItemID, customerID: $customerID, warehouseID: $warehouseID, reason: $reason, photoUrl: $photoUrl) {
              replacementID photoProofUrl liveStockQty recommendedResolution
            }
          }`,
          {
            orderID: orderId.value,
            orderItemID: selectedOrderItemId.value,
            customerID: customerId.value,
            warehouseID: warehouseId.value,
            reason: reason.value,
            photoUrl: photoUrl.value || null
          }
        );
        store.commit('SET_REPLACEMENT_DRAFT', {
          orderId: orderId.value,
          orderItemId: selectedOrderItemId.value,
          replacementId: data.submitReplacement.replacementID,
          photoProofUrl: data.submitReplacement.photoProofUrl,
          reason: reason.value
        });
        router.push(`/orders/order/${orderId.value}/completed/help/replacement/item`);
      } catch (err) {
        error.value = err.message;
      } finally {
        submitting.value = false;
      }
    }

    Vue.onMounted(() => loadOrder());

    return {
      orderId,
      order,
      selectedOrderItemId,
      reason,
      photoUrl,
      uploading,
      submitting,
      error,
      handleFileUpload,
      continueToResolution
    };
  }
};
