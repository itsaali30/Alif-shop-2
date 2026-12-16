window.AlifComponents = window.AlifComponents || {};

window.AlifComponents.LocationBanner = {
  template: '#tpl-location-banner',
  setup() {
    const store = Vuex.useStore();
    const location = Vue.computed(() => store.state.location);
    const serviceable = Vue.computed(() => store.getters.isServiceable);
    const gpsDetecting = Vue.computed(() => store.state.location.gpsStatus === 'detecting');
    const gpsError = Vue.computed(() => store.state.location.gpsError);

    async function switchToDefaultWarehouse() {
      await store.dispatch('resolveWarehouseByCoords', {
        lat: 17.3890,
        lng: 78.4620,
        label: 'Home (Chanchalguda)',
        addressLine1: '14-8-102 Chavni Main Road, Dabeerpura',
        source: 'manual'
      });
    }

    async function useMobileGps() {
      await store.dispatch('detectCustomerLocation');
    }

    function openPicker() {
      store.commit('SET_LOCATION_MODAL', true);
    }

    return { location, serviceable, gpsDetecting, gpsError, switchToDefaultWarehouse, useMobileGps, openPicker };
  }
};
