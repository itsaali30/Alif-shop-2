// Vue Router 4 Configuration - Alif Shop
const routes = [
  { path: '/', component: ShopHome },
  { path: '/cart', component: CartView },
  { path: '/order-track/:id', component: OrderTrack },
  { path: '/profile', component: CustomerProfile }
];

const router = VueRouter.createRouter({
  history: VueRouter.createWebHashHistory(),
  routes
});
