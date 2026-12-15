window.AlifPages = window.AlifPages || {};

window.AlifPages.ProfileWallet = {
  template: '#tpl-profile-wallet',
  setup() {
    const store = Vuex.useStore();
    const route = VueRouter.useRoute();
    const customerId = Vue.computed(() => parseInt(route.params.id, 10) || store.getters.customerId);
    const wallet = Vue.ref({ balance: 0, currency: 'INR', ledger: [] });
    const topupAmount = Vue.ref(250);
    const loading = Vue.ref(true);
    const statusMsg = Vue.ref('');

    async function loadWallet() {
      loading.value = true;
      try {
        const data = await window.AlifGraphQL.request(
          `query GetWallet($customerID: Int!) {
            wallet(customerID: $customerID) {
              walletID balance currency
              ledger { ledgerID type amount balanceAfter description referenceID createdAt }
            }
          }`,
          { customerID: customerId.value }
        );
        wallet.value = data.wallet;
      } finally {
        loading.value = false;
      }
    }

    async function topUp(method) {
      const data = await window.AlifGraphQL.request(
        `mutation TopUp($customerID: Int!, $amount: Float!, $method: String!) {
          topUpWallet(customerID: $customerID, amount: $amount, method: $method) {
            walletID balance currency
            ledger { ledgerID type amount balanceAfter description referenceID createdAt }
          }
        }`,
        { customerID: customerId.value, amount: Number(topupAmount.value), method }
      );
      wallet.value = data.topUpWallet;
      statusMsg.value = `₹${topupAmount.value} added via ${method}!`;
    }

    Vue.onMounted(() => loadWallet());

    return { customerId, wallet, topupAmount, loading, statusMsg, topUp };
  }
};
