window.AlifPages = window.AlifPages || {};

window.AlifPages.ProfileAddress = {
  template: '#tpl-profile-address',
  setup() {
    const store = Vuex.useStore();
    const route = VueRouter.useRoute();
    const customerId = Vue.computed(() => parseInt(route.params.id, 10) || store.getters.customerId);
    const addresses = Vue.ref([]);
    const loading = Vue.ref(true);
    const form = Vue.reactive({
      label: 'New Address',
      addressLine1: '',
      landmark: '',
      area: 'Chanchalguda',
      city: 'Hyderabad',
      lat: 17.3865,
      lng: 78.4590,
      isDefault: true
    });

    async function loadAddresses() {
      loading.value = true;
      try {
        const data = await window.AlifGraphQL.request(
          `query GetAddresses($customerID: Int!) {
            customerAddresses(customerID: $customerID) {
              addressID label addressLine1 landmark area city lat lng isDefault
              distanceKm nearestWarehouseID nearestWarehouseName isServiceable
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
        addressLine1: addr.addressLine1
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
        addressLine1: form.addressLine1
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

    return { customerId, addresses, loading, form, activateAddress, saveNewAddress, removeAddress };
  }
};
