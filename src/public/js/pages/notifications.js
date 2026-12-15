window.AlifPages = window.AlifPages || {};

window.AlifPages.Notifications = {
  template: '#tpl-notifications',
  setup() {
    const store = Vuex.useStore();
    const loading = Vue.ref(true);
    const items = Vue.ref([]);
    const customerId = Vue.computed(() => store.getters.customerId);
    const warehouseId = Vue.computed(() => store.getters.activeWarehouseId);

    async function loadNotifications() {
      loading.value = true;
      try {
        const data = await window.AlifGraphQL.request(
          `query GetNotifications($customerID: Int, $warehouseID: Int) {
            notifications(customerID: $customerID, warehouseID: $warehouseID) {
              notificationID type title message targetRoute isRead createdAt
            }
          }`,
          { customerID: customerId.value, warehouseID: warehouseId.value }
        );
        items.value = data.notifications || [];
        store.commit('SET_UNREAD_COUNT', items.value.filter((n) => !n.isRead).length);
      } finally {
        loading.value = false;
      }
    }

    async function markRead(n) {
      if (n.isRead) return;
      await window.AlifGraphQL.request(
        `mutation MarkRead($notificationID: Int!) { markNotificationRead(notificationID: $notificationID) }`,
        { notificationID: n.notificationID }
      );
      n.isRead = true;
      store.commit('SET_UNREAD_COUNT', items.value.filter((i) => !i.isRead).length);
    }

    Vue.onMounted(() => loadNotifications());

    return { loading, items, warehouseId, markRead };
  }
};
