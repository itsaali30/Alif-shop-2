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
      addressLine1: 'Chanchalguda, Hyderabad',
      lat: 17.3890,
      lng: 78.4620
    });
    const loading = Vue.ref(false);
    const error = Vue.ref('');

    function captureGps() {
      if (!navigator.geolocation) return;
      navigator.geolocation.getCurrentPosition((pos) => {
        form.lat = Number(pos.coords.latitude.toFixed(6));
        form.lng = Number(pos.coords.longitude.toFixed(6));
      });
    }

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
          addressLine1: form.addressLine1
        });
        router.push('/home');
      } catch (err) {
        error.value = err.message;
      } finally {
        loading.value = false;
      }
    }

    return { form, loading, error, captureGps, submitSignup };
  }
};
