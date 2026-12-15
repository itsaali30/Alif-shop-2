window.AlifPages = window.AlifPages || {};

window.AlifPages.NotFound = {
  template: '#tpl-not-found',
  setup() {
    const route = VueRouter.useRoute();
    return { attemptedPath: route.fullPath };
  }
};
