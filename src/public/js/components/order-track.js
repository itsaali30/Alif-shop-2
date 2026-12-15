// Order Track Component - Alif Shop
const OrderTrack = {
  template: `
    <div class="container py-3" style="max-width: 560px;">
      
      <!-- Top Nav -->
      <div class="d-flex align-items-center mb-3">
        <router-link to="/" class="btn btn-light btn-sm rounded-circle p-2 me-2">
          <i class="bi bi-arrow-left"></i>
        </router-link>
        <h5 class="fw-bold mb-0 text-dark">Track Delivery</h5>
      </div>

      <!-- Live ETA & OTP Card -->
      <div class="card border-0 shadow-sm rounded-4 p-4 text-center bg-white mb-3">
        <div class="small text-muted fw-bold text-uppercase">ESTIMATED ARRIVAL</div>
        <div class="display-5 fw-bold text-success my-1">11 Mins</div>
        <p class="small text-muted mb-3">Arriving from Alif Dark Store - Dabeerpura</p>

        <!-- Customer Shareable OTP Card (hidden once delivered) -->
        <div v-if="orderOtp && status !== 'DELIVERED'" class="p-3 bg-light rounded-4 border mx-auto" style="max-width: 320px;">
          <div class="small text-muted fw-bold">DELIVERY HANDOVER OTP</div>
          <div class="display-6 fw-bold text-primary letter-spacing-2 my-1">{{ orderOtp }}</div>
          <small class="text-muted">Share this 4-digit code with the rider when they arrive</small>
        </div>
      </div>

      <!-- Live Order Milestones Timeline -->
      <div class="card border-0 shadow-sm rounded-4 p-4 bg-white mb-3">
        <h6 class="fw-bold text-dark mb-3">Order Status</h6>

        <div class="d-flex align-items-start mb-3">
          <div class="p-2 bg-success text-white rounded-circle me-3">
            <i class="bi bi-check-lg"></i>
          </div>
          <div>
            <div class="fw-bold text-dark">Order Received & Confirmed</div>
            <div class="small text-muted">Sent to Dark Store Floor Lead</div>
          </div>
        </div>

        <div class="d-flex align-items-start mb-3">
          <div class="p-2 bg-success text-white rounded-circle me-3">
            <i class="bi bi-box-seam"></i>
          </div>
          <div>
            <div class="fw-bold text-dark">Items Bagged at Dark Store</div>
            <div class="small text-muted">Staged at Shelf Bin for Rider pickup</div>
          </div>
        </div>

        <div class="d-flex align-items-start mb-3">
          <div class="p-2 bg-warning text-dark rounded-circle me-3">
            <i class="bi bi-bicycle"></i>
          </div>
          <div>
            <div class="fw-bold text-dark">Rider On The Way</div>
            <div class="small text-muted">Delivery partner is heading to your doorstep</div>
          </div>
        </div>
      </div>

      <!-- Assigned Rider Contact Card -->
      <div class="card border-0 shadow-sm rounded-4 p-3 bg-white mb-3">
        <div class="d-flex justify-content-between align-items-center">
          <div class="d-flex align-items-center">
            <div class="bg-success text-white rounded-circle p-3 me-3">
              <i class="bi bi-person-fill fs-4"></i>
            </div>
            <div>
              <div class="fw-bold text-dark">{{ riderName }}</div>
              <div class="small text-muted">Motorcycle • Rating 4.85 ★</div>
            </div>
          </div>

          <a :href="'tel:' + riderPhone" class="btn btn-outline-success btn-sm rounded-pill px-3 py-2 fw-bold">
            <i class="bi bi-telephone-fill me-1"></i> Call Rider
          </a>
        </div>
      </div>

      <div class="text-center mt-3">
        <router-link to="/" class="btn btn-outline-secondary btn-sm rounded-pill px-4">
          Back to Store
        </router-link>
      </div>

    </div>
  `,
  data() {
    return {
      orderId: this.$route.params.id || '801',
      status: 'PLACED',
      orderOtp: '4829',
      riderName: 'Mohammed Imran',
      riderPhone: '9876543210'
    };
  }
};
