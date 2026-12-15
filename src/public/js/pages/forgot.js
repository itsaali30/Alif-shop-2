window.AlifPages = window.AlifPages || {};

window.AlifPages.Forgot = {
  template: '#tpl-forgot',
  setup() {
    const router = VueRouter.useRouter();
    const identifier = Vue.ref('rafiq@alifmart.in');
    const otp = Vue.ref('');
    const newPassword = Vue.ref('');
    const step = Vue.ref(1);
    const demoOtpHint = Vue.ref('');
    const message = Vue.ref('');
    const error = Vue.ref('');

    async function sendOtp() {
      error.value = '';
      try {
        const data = await window.AlifGraphQL.request(
          `mutation RequestOtp($identifier: String!) {
            requestOtp(identifier: $identifier) { sent message demoOtp }
          }`,
          { identifier: identifier.value }
        );
        demoOtpHint.value = data.requestOtp.demoOtp;
        otp.value = data.requestOtp.demoOtp || '';
        message.value = data.requestOtp.message;
        step.value = 2;
      } catch (err) {
        error.value = err.message;
      }
    }

    async function resetPassword() {
      error.value = '';
      try {
        await window.AlifGraphQL.request(
          `mutation ResetPwd($identifier: String!, $otp: String!, $newPassword: String!) {
            resetPasswordWithOtp(identifier: $identifier, otp: $otp, newPassword: $newPassword)
          }`,
          { identifier: identifier.value, otp: otp.value, newPassword: newPassword.value }
        );
        message.value = 'Password updated! Redirecting to login...';
        setTimeout(() => router.push('/login'), 1200);
      } catch (err) {
        error.value = err.message;
      }
    }

    return { identifier, otp, newPassword, step, demoOtpHint, message, error, sendOtp, resetPassword };
  }
};
