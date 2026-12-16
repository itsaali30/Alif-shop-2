window.AlifPages = window.AlifPages || {};

window.AlifPages.Signup = {
  template: '#tpl-signup',
  setup() {
    const store = Vuex.useStore();
    const router = VueRouter.useRouter();
    const form = Vue.reactive({
      name: '',
      email: '',
      phone: '',
      password: '',
      addressLine1: store.state.location.source === 'gps' ? store.state.location.addressLine1 : '',
      lat: store.state.location.lat || 17.3890,
      lng: store.state.location.lng || 78.4620
    });
    const loading = Vue.ref(false);
    const gpsLoading = Vue.ref(false);
    const error = Vue.ref('');

    async function captureGps() {
      gpsLoading.value = true;
      error.value = '';
      try {
        const coords = await window.AlifGeo.captureCoords();
        form.lat = coords.lat;
        form.lng = coords.lng;
        if (!form.addressLine1 || form.addressLine1 === 'Chanchalguda, Hyderabad') {
          form.addressLine1 = coords.addressLine1;
        }
        await store.dispatch('resolveWarehouseByCoords', {
          lat: coords.lat,
          lng: coords.lng,
          label: coords.label,
          addressLine1: coords.addressLine1,
          accuracy: coords.accuracy,
          source: 'gps'
        });
      } catch (err) {
        error.value = err.message;
      } finally {
        gpsLoading.value = false;
      }
    }

    Vue.onMounted(() => {
      if (store.state.location.source !== 'gps') {
        captureGps().catch(() => {});
      }
    });

    async function submitSignup() {
      loading.value = true;
      error.value = '';
      try {
        const data = await window.AlifGraphQL.request(
          `mutation Signup($name: String!, $email: String!, $phone: String!, $password: String!, $lat: Float, $lng: Float, $addressLine1: String) {
            signup(name: $name, email: $email, phone: $phone, password: $password, lat: $lat, lng: $lng, addressLine1: $addressLine1) {
              token
              customer { customerID name email phone avatarUrl defaultWarehouseID }
            }
          }`,
          form
        );
        store.commit('SET_AUTH', data.signup);
        await store.dispatch('resolveWarehouseByCoords', {
          lat: form.lat,
          lng: form.lng,
          label: 'Home',
          addressLine1: form.addressLine1,
          source: store.state.location.source === 'gps' ? 'gps' : 'manual'
        });
        router.push('/home');
      } catch (err) {
        error.value = err.message;
      } finally {
        loading.value = false;
      }
    }

    return { form, loading, gpsLoading, error, captureGps, submitSignup };
  }
};
