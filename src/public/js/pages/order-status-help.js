window.AlifPages = window.AlifPages || {};

window.AlifPages.OrderStatusHelp = {
  template: '#tpl-order-status-help',
  setup() {
    const store = Vuex.useStore();
    const route = VueRouter.useRoute();
    const orderId = Vue.computed(() => parseInt(route.params.id, 10));
    const customerId = Vue.computed(() => store.getters.customerId);
    const actionMsg = Vue.ref('');

    async function sendQuickHelp(subject, message) {
      await window.AlifGraphQL.request(
        `mutation QuickTicket($customerID: Int!, $orderID: Int, $category: String!, $subject: String!, $message: String!) {
          createSupportTicket(customerID: $customerID, orderID: $orderID, category: $category, subject: $subject, message: $message) {
            ticketID status
          }
        }`,
        {
          customerID: customerId.value,
          orderID: orderId.value,
          category: 'Live Order Help',
          subject,
          message
        }
      );
      actionMsg.value = `Live support alert sent for Order #ALIF-${String(orderId.value).padStart(5, '0')}: "${subject}".`;
    }

    return { orderId, actionMsg, sendQuickHelp };
  }
};
