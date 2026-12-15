window.AlifPages = window.AlifPages || {};

window.AlifPages.Profile = {
  template: '#tpl-profile',
  setup() {
    const store = Vuex.useStore();
    const route = VueRouter.useRoute();
    const router = VueRouter.useRouter();
    const loading = Vue.ref(true);
    const profile = Vue.ref(null);
    const customerId = Vue.computed(() => parseInt(route.params.id, 10) || store.getters.customerId);

    async function loadProfile() {
      loading.value = true;
      try {
        const data = await window.AlifGraphQL.request(
          `query GetProfile($customerID: Int!) {
            customerProfile(customerID: $customerID) {
              customer { customerID name email phone avatarUrl defaultWarehouseID }
              wallet { balance currency }
              recentOrdersCount
              addresses { addressID label addressLine1 distanceKm isServiceable }
            }
          }`,
          { customerID: customerId.value }
        );
        profile.value = data.customerProfile;
      } finally {
        loading.value = false;
      }
    }

    function logout() {
      store.commit('LOGOUT');
      router.push('/login');
    }

    Vue.onMounted(() => loadProfile());

    return { loading, profile, customerId, logout };
  }
};
