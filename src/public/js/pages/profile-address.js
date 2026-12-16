window.AlifPages = window.AlifPages || {};

window.AlifPages.ProfileAddress = {
  template: '#tpl-profile-address',
  setup() {
    const store = Vuex.useStore();
    const route = VueRouter.useRoute();
    const customerId = Vue.computed(() => parseInt(route.params.id, 10) || store.getters.customerId);
    const addresses = Vue.ref([]);
    const loading = Vue.ref(true);
    const gpsLoading = Vue.ref(false);
    const gpsError = Vue.ref('');
    const activeRadiusKm = Vue.computed(() => store.state.location.radiusKm || 3.1);
    const form = Vue.reactive({
      label: 'New Address',
      addressLine1: store.state.location.source === 'gps' ? store.state.location.addressLine1 : '',
      landmark: '',
      area: store.state.location.source === 'gps' ? store.state.location.label : '',
      city: 'Hyderabad',
      lat: store.state.location.lat || 17.3865,
      lng: store.state.location.lng || 78.4590,
      isDefault: true
    });

    async function captureGps() {
      gpsLoading.value = true;
      gpsError.value = '';
      try {
        const coords = await window.AlifGeo.captureCoords();
        form.lat = coords.lat;
        form.lng = coords.lng;
        if (coords.addressLine1) form.addressLine1 = coords.addressLine1;
        if (coords.area) form.area = coords.area;
        if (coords.city) form.city = coords.city;
      } catch (err) {
        gpsError.value = err.message;
      } finally {
        gpsLoading.value = false;
      }
    }

    async function loadAddresses() {
      loading.value = true;
      try {
        const data = await window.AlifGraphQL.request(
          `query GetAddresses($customerID: Int!) {
            customerAddresses(customerID: $customerID) {
              addressID label addressLine1 landmark area city lat lng isDefault
              distanceKm radiusKm nearestWarehouseID nearestWarehouseName isServiceable
            }
          }`,
          { customerID: customerId.value }
        );
        addresses.value = data.customerAddresses || [];
      } finally {
        loading.value = false;
      }
    }

    async function activateAddress(addr) {
      await window.AlifGraphQL.request(
        `mutation SetDef($customerID: Int!, $addressID: Int!) {
          setDefaultAddress(customerID: $customerID, addressID: $addressID) { addressID }
        }`,
        { customerID: customerId.value, addressID: addr.addressID }
      );
      await store.dispatch('resolveWarehouseByCoords', {
        lat: addr.lat,
        lng: addr.lng,
        label: addr.label,
        addressLine1: addr.addressLine1,
        source: 'address'
      });
      await loadAddresses();
    }

    async function saveNewAddress() {
      if (!form.addressLine1.trim()) return;
      await window.AlifGraphQL.request(
        `mutation AddAddr($customerID: Int!, $label: String!, $addressLine1: String!, $landmark: String, $area: String, $city: String, $lat: Float!, $lng: Float!, $isDefault: Boolean) {
          addAddress(customerID: $customerID, label: $label, addressLine1: $addressLine1, landmark: $landmark, area: $area, city: $city, lat: $lat, lng: $lng, isDefault: $isDefault) {
            addressID
          }
        }`,
        { customerID: customerId.value, ...form }
      );
      await store.dispatch('resolveWarehouseByCoords', {
        lat: form.lat,
        lng: form.lng,
        label: form.label,
        addressLine1: form.addressLine1,
        source: 'address'
      });
      form.addressLine1 = '';
      await loadAddresses();
    }

    async function removeAddress(addressID) {
      await window.AlifGraphQL.request(
        `mutation DelAddr($customerID: Int!, $addressID: Int!) { deleteAddress(customerID: $customerID, addressID: $addressID) }`,
        { customerID: customerId.value, addressID }
      );
      await loadAddresses();
    }

    Vue.onMounted(() => loadAddresses());

    return { customerId, addresses, loading, gpsLoading, gpsError, activeRadiusKm, form, captureGps, activateAddress, saveNewAddress, removeAddress };
  }
};
