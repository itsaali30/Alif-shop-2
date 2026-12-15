// Customer Profile Component - Alif Shop
const CustomerProfile = {
  template: `
    <div class="container py-3" style="max-width: 560px;">
      
      <!-- Top Nav -->
      <div class="d-flex align-items-center mb-3">
        <router-link to="/" class="btn btn-light btn-sm rounded-circle p-2 me-2">
          <i class="bi bi-arrow-left"></i>
        </router-link>
        <h5 class="fw-bold mb-0 text-dark">My Account</h5>
      </div>

      <!-- Customer Info Card -->
      <div class="card border-0 shadow-sm rounded-4 p-4 bg-white mb-3">
        <div class="d-flex align-items-center mb-3">
          <div class="bg-success text-white rounded-circle p-3 me-3 fs-3">
            <i class="bi bi-person-circle"></i>
          </div>
          <div>
            <h5 class="fw-bold text-dark mb-0">Shaik Farooq</h5>
            <div class="small text-muted">+91 9988776655 • farooq@example.com</div>
            <span class="badge bg-success bg-opacity-10 text-success rounded-pill mt-1">Alif Premium Member</span>
          </div>
        </div>
      </div>

      <!-- Past Orders List -->
      <div class="card border-0 shadow-sm rounded-4 p-3 bg-white mb-3">
        <h6 class="fw-bold text-dark mb-3">Order History</h6>

        <div v-for="ord in pastOrders" :key="ord.id" class="p-3 mb-2 rounded-3 border bg-light">
          <div class="d-flex justify-content-between align-items-start mb-1">
            <div>
              <span class="fw-bold text-dark">Order #{{ ord.id }}</span>
              <div class="small text-muted">{{ ord.date }} • {{ ord.itemsCount }} items</div>
            </div>
            <span class="fw-bold text-success fs-6">₹{{ ord.amount }}</span>
          </div>

          <div class="d-flex justify-content-between align-items-center mt-2 pt-2 border-top">
            <span class="badge bg-success py-1 px-2">{{ ord.status }}</span>
            <router-link :to="'/order-track/' + ord.id" class="btn btn-sm btn-link text-success p-0 text-decoration-none small fw-semibold">
              Track Again <i class="bi bi-chevron-right"></i>
            </router-link>
          </div>
        </div>
      </div>

      <div class="text-center">
        <router-link to="/" class="btn btn-outline-secondary btn-sm rounded-pill px-4">
          Back to Shopping
        </router-link>
      </div>

    </div>
  `,
  data() {
    return {
      pastOrders: [
        { id: 801, date: 'Today, 02:08 PM', itemsCount: 4, amount: 738, status: 'DELIVERED' },
        { id: 795, date: 'Yesterday, 07:15 PM', itemsCount: 2, amount: 245, status: 'DELIVERED' },
        { id: 780, date: '05 Nov 2026', itemsCount: 6, amount: 980, status: 'DELIVERED' }
      ]
    };
  }
};
