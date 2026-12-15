window.AlifComponents = window.AlifComponents || {};

window.AlifComponents.LocationBanner = {
  template: '#tpl-location-banner',
  setup() {
    const store = Vuex.useStore();
    const location = Vue.computed(() => store.state.location);
    const serviceable = Vue.computed(() => store.getters.isServiceable);

    async function switchToDefaultWarehouse() {
      await store.dispatch('resolveWarehouseByCoords', {
        lat: 17.3890,
        lng: 78.4620,
        label: 'Home (Chanchalguda)',
        addressLine1: '14-8-102 Chavni Main Road, Dabeerpura'
      });
    }

    function openPicker() {
      store.commit('SET_LOCATION_MODAL', true);
    }

    return { location, serviceable, switchToDefaultWarehouse, openPicker };
  }
};
