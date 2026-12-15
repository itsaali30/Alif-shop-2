window.AlifPages = window.AlifPages || {};

window.AlifPages.ProfileSupport = {
  template: '#tpl-profile-support',
  setup() {
    const store = Vuex.useStore();
    const route = VueRouter.useRoute();
    const customerId = Vue.computed(() => parseInt(route.params.id, 10) || store.getters.customerId);
    const tickets = Vue.ref([]);
    const form = Vue.reactive({
      orderID: '',
      category: 'Delivery Delay',
      subject: '',
      message: ''
    });
    const successMsg = Vue.ref('');

    async function loadTickets() {
      const data = await window.AlifGraphQL.request(
        `query Tickets($customerID: Int!) {
          supportTickets(customerID: $customerID) {
            ticketID orderID category subject message status resolution createdAt
          }
        }`,
        { customerID: customerId.value }
      );
      tickets.value = data.supportTickets || [];
    }

    async function submitTicket() {
      if (!form.subject.trim() || !form.message.trim()) return;
      await window.AlifGraphQL.request(
        `mutation CreateTicket($customerID: Int!, $orderID: Int, $category: String!, $subject: String!, $message: String!) {
          createSupportTicket(customerID: $customerID, orderID: $orderID, category: $category, subject: $subject, message: $message) {
            ticketID
          }
        }`,
        {
          customerID: customerId.value,
          orderID: form.orderID ? parseInt(form.orderID, 10) : null,
          category: form.category,
          subject: form.subject,
          message: form.message
        }
      );
      form.subject = '';
      form.message = '';
      successMsg.value = 'Support ticket created! Our 10-min desk will respond shortly.';
      await loadTickets();
    }

    Vue.onMounted(() => loadTickets());

    return { customerId, tickets, form, successMsg, submitTicket };
  }
};
