window.AlifComponents = window.AlifComponents || {};

window.AlifComponents.Navbar = {
  template: '#tpl-navbar',
  setup() {
    const store = Vuex.useStore();
    const router = VueRouter.useRouter();
    const searchText = Vue.ref('');

    const location = Vue.computed(() => store.state.location);
    const serviceable = Vue.computed(() => store.getters.isServiceable);
    const activeWarehouse = Vue.computed(() => store.state.location.activeWarehouse);
    const cartCount = Vue.computed(() => store.getters.cartCount);
    const unreadCount = Vue.computed(() => store.state.notificationsUnread);
    const customer = Vue.computed(() => store.state.auth.customer);
    const modalOpen = Vue.computed(() => store.state.locationModalOpen);

    function submitSearch() {
      const q = searchText.value.trim();
      router.push({ path: '/search', query: q ? { q } : {} });
    }

    function openLocationModal() {
      store.commit('SET_LOCATION_MODAL', true);
    }

    function closeLocationModal() {
      store.commit('SET_LOCATION_MODAL', false);
    }

    async function selectPresetLocation(preset) {
      await store.dispatch('resolveWarehouseByCoords', preset);
      store.commit('SET_LOCATION_MODAL', false);
    }

    function useBrowserGps() {
      if (!navigator.geolocation) {
        alert('Geolocation is not supported by your browser.');
        return;
      }
      navigator.geolocation.getCurrentPosition(
        async (pos) => {
          await store.dispatch('resolveWarehouseByCoords', {
            lat: pos.coords.latitude,
            lng: pos.coords.longitude,
            label: 'Current GPS Location',
            addressLine1: `GPS (${pos.coords.latitude.toFixed(4)}, ${pos.coords.longitude.toFixed(4)})`
          });
          store.commit('SET_LOCATION_MODAL', false);
        },
        () => {
          alert('Unable to read GPS location; using saved Chanchalguda coordinates.');
        }
      );
    }

    return {
      searchText,
      location,
      serviceable,
      activeWarehouse,
      cartCount,
      unreadCount,
      customer,
      modalOpen,
      submitSearch,
      openLocationModal,
      closeLocationModal,
      selectPresetLocation,
      useBrowserGps
    };
  }
};
