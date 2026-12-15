window.AlifPages = window.AlifPages || {};

window.AlifPages.ProfileRedirect = {
  template: '<div class="container py-5 text-center"><div class="spinner-border text-success"></div></div>',
  setup() {
    const store = Vuex.useStore();
    const router = VueRouter.useRouter();
    Vue.onMounted(() => {
      const id = store.getters.customerId;
      if (!store.getters.isAuthenticated) {
        router.replace('/login');
      } else {
        router.replace(`/profile/${id}/`);
      }
    });
    return {};
  }
};
