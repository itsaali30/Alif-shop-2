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
    const gpsDetecting = Vue.computed(() => store.state.location.gpsStatus === 'detecting');
    const gpsError = Vue.computed(() => store.state.location.gpsError);
    const areaQuery = Vue.ref('');
    const areaResults = Vue.ref([]);
    const searchingArea = Vue.ref(false);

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
      await store.dispatch('resolveWarehouseByCoords', { ...preset, source: 'manual' });
      store.commit('SET_LOCATION_MODAL', false);
    }

    async function useBrowserGps() {
      await store.dispatch('detectCustomerLocation', { closeModal: true });
    }

    async function searchArea() {
      const q = areaQuery.value.trim();
      if (!q) {
        areaResults.value = [];
        return;
      }
      searchingArea.value = true;
      try {
        const res = await fetch(`/api/nominatim/search?q=${encodeURIComponent(q)}`);
        const data = await res.json();
        areaResults.value = Array.isArray(data) ? data : [];
      } catch (_) {
        areaResults.value = [];
      } finally {
        searchingArea.value = false;
      }
    }

    async function pickSearchResult(item) {
      const lat = Number(parseFloat(item.lat).toFixed(6));
      const lng = Number(parseFloat(item.lon).toFixed(6));
      if (!Number.isFinite(lat) || !Number.isFinite(lng)) return;
      const shortLabel = (item.display_name || '').split(',')[0] || 'Selected Area';
      await store.dispatch('resolveWarehouseByCoords', {
        lat,
        lng,
        label: shortLabel,
        addressLine1: item.display_name || shortLabel,
        source: 'manual',
        accuracy: null
      });
      areaResults.value = [];
      areaQuery.value = '';
      store.commit('SET_LOCATION_MODAL', false);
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
      gpsDetecting,
      gpsError,
      areaQuery,
      areaResults,
      searchingArea,
      submitSearch,
      openLocationModal,
      closeLocationModal,
      selectPresetLocation,
      useBrowserGps,
      searchArea,
      pickSearchResult
    };
  }
};
