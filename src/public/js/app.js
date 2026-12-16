(function () {
  // Mobile browsers block navigator.geolocation on http:// non-localhost links (e.g. http://*.ngrok-free.app).
  // Automatically upgrade ngrok HTTP URLs to HTTPS so mobile GPS works seamlessly.
  if (window.location.protocol === 'http:' && /ngrok/i.test(window.location.hostname)) {
    window.location.replace(
      'https://' +
        window.location.host +
        window.location.pathname +
        window.location.search +
        window.location.hash
    );
    return;
  }

  const P = window.AlifPages;
  const C = window.AlifComponents;

  const routes = [
    { path: '/', redirect: '/home' },
    { path: '/home', component: P.Home },
    { path: '/categories', component: P.Categories },
    { path: '/category/:id/items', component: P.CategoryItems },
    { path: '/category/:id/items/item/:itemId', component: P.ItemDetail },
    { path: '/search', component: P.Search },
    { path: '/notifications', component: P.Notifications },

    // Auth
    { path: '/signup', component: P.Signup },
    { path: '/login', component: P.Login },
    { path: '/forgot', component: P.Forgot },

    // Profile & Wallet
    { path: '/profile', component: P.ProfileRedirect },
    { path: '/profile/:id/', component: P.Profile },
    { path: '/profile/:id', component: P.Profile },
    { path: '/profile/:id/address', component: P.ProfileAddress },
    { path: '/profile/:id/wallet', component: P.ProfileWallet },
    { path: '/profile/:id/support/order', component: P.ProfileSupport },

    // Cart & Checkout
    { path: '/cart', component: P.Cart },
    { path: '/buynow/order/:id/payment', component: P.Payment },
    { path: '/buynow/order/:orderId/payment/:paymentId', component: P.PaymentStatus },

    // Orders & Kafka-Powered Live Tracking
    { path: '/orders-history', component: P.OrdersHistory },
    { path: '/orders/order/:id', component: P.OrderDetail },
    { path: '/orders/order/:id/item', component: P.OrderItems },
    { path: '/orders/order/:id/repeat', component: P.OrderRepeat },
    { path: '/orders/order/:id/status/', component: P.OrderStatus },
    { path: '/orders/order/:id/status', component: P.OrderStatus },
    { path: '/orders/order/:id/status/help', component: P.OrderStatusHelp },
    { path: '/orders/order/:id/status/help/get-rider-detail', component: P.RiderDetail },

    // Post-Delivery Return & Replacement Flow
    { path: '/orders/order/:id/return', component: P.ReturnOrder },
    { path: '/orders/order/:id/completed/help/replacement', component: P.Replacement },
    { path: '/orders/order/:id/completed/help/replacement/item', component: P.ReplacementItem },
    { path: '/orders/order/:orderId/completed/help/replacement/item/order/:replacementOrderId', component: P.ReplacementOrder },

    // Legal & Fallback
    { path: '/Privacy-Policy', component: P.Privacy },
    { path: '/Terms-of-Use', component: P.Terms },
    { path: '/404', component: P.NotFound },
    { path: '/:pathMatch(.*)*', component: P.NotFound }
  ];

  const router = VueRouter.createRouter({
    history: VueRouter.createWebHistory(),
    routes,
    scrollBehavior() {
      return { top: 0 };
    }
  });

  const app = Vue.createApp({
    setup() {
      const store = Vuex.useStore();
      Vue.onMounted(async () => {
        try {
          await store.dispatch('resolveWarehouseByCoords', {
            lat: store.state.location.lat,
            lng: store.state.location.lng
          });
        } catch (_) {}

        // Automatically capture customer's mobile/browser GPS unless they explicitly locked a manual/saved address
        if (store.state.location.source !== 'manual' && store.state.location.source !== 'address') {
          store.dispatch('detectCustomerLocation').catch(() => {});
        }
      });
      return {};
    }
  });

  app.component('am-navbar', C.Navbar);
  app.component('am-floating-cart', C.FloatingCart);
  app.component('am-product-card', C.ProductCard);
  app.component('am-location-banner', C.LocationBanner);
  app.component('am-tracking-map', C.TrackingMap);

  app.use(window.AlifStore);
  app.use(router);
  app.mount('#app');
})();
