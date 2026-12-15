// Cart View Component - Alif Shop
const CartView = {
  template: `
    <div class="container py-3" style="max-width: 560px;">
      
      <!-- Top Nav -->
      <div class="d-flex align-items-center mb-3">
        <router-link to="/" class="btn btn-light btn-sm rounded-circle p-2 me-2">
          <i class="bi bi-arrow-left"></i>
        </router-link>
        <h5 class="fw-bold mb-0 text-dark">Checkout & Cart</h5>
      </div>

      <!-- Empty Cart State -->
      <div v-if="cart.length === 0" class="card border-0 shadow-sm rounded-4 p-5 text-center bg-white my-4">
        <i class="bi bi-cart-x fs-1 text-muted mb-2"></i>
        <h5 class="fw-bold text-dark">Your Cart is Empty</h5>
        <p class="small text-muted mb-3">Browse fresh groceries from Dark Store</p>
        <router-link to="/" class="btn btn-success btn-sm rounded-pill px-4 mx-auto">
          Start Shopping
        </router-link>
      </div>

      <!-- Cart With Items -->
      <div v-else>
        <!-- 10 Mins Delivery Guarantee Banner -->
        <div class="alert alert-success d-flex align-items-center p-3 rounded-4 mb-3 border-0 bg-success bg-opacity-10 text-success">
          <i class="bi bi-clock-history fs-3 me-3"></i>
          <div>
            <div class="fw-bold">10-15 Mins Superfast Delivery</div>
            <div class="small">Items will be dispatched from Dark Store #1 (Dabeerpura)</div>
          </div>
        </div>

        <!-- Items In Cart -->
        <div class="card border-0 shadow-sm rounded-4 p-3 bg-white mb-3">
          <h6 class="fw-bold text-dark mb-3">Review Items ({{ totalItems }})</h6>

          <div v-for="it in cart" :key="it.productId" class="d-flex justify-content-between align-items-center py-2 border-bottom">
            <div>
              <div class="fw-bold text-dark small">{{ it.name }}</div>
              <div class="small text-muted">₹{{ it.price }} x {{ it.quantity }}</div>
            </div>

            <div class="d-flex align-items-center">
              <div class="btn-group btn-group-sm me-3">
                <button class="btn btn-outline-success px-2 py-0 fw-bold" @click="removeFromCart(it)">-</button>
                <button class="btn btn-success px-2 py-0 text-white fw-bold">{{ it.quantity }}</button>
                <button class="btn btn-outline-success px-2 py-0 fw-bold" @click="addToCart(it)">+</button>
              </div>
              <div class="fw-bold text-dark" style="width: 55px; text-align: right;">
                ₹{{ it.price * it.quantity }}
              </div>
            </div>
          </div>
        </div>

        <!-- Delivery Address Card -->
        <div class="card border-0 shadow-sm rounded-4 p-3 bg-white mb-3">
          <div class="d-flex justify-content-between align-items-center mb-2">
            <h6 class="fw-bold text-dark mb-0"><i class="bi bi-geo-alt-fill text-danger me-1"></i> Delivery Address</h6>
            <button class="btn btn-sm btn-link text-success p-0 small text-decoration-none" @click="editAddress = !editAddress">Change</button>
          </div>
          
          <div v-if="!editAddress">
            <div class="fw-semibold text-dark small">{{ customerName }} ({{ customerPhone }})</div>
            <div class="small text-muted">{{ address }}</div>
          </div>

          <div v-else class="mt-2">
            <input type="text" class="form-control form-control-sm mb-2" v-model="customerName" placeholder="Your Full Name">
            <input type="tel" class="form-control form-control-sm mb-2" v-model="customerPhone" placeholder="Mobile Number">
            <textarea class="form-control form-control-sm" rows="2" v-model="address" placeholder="Flat / House / Landmark"></textarea>
          </div>
        </div>

        <!-- Payment Method -->
        <div class="card border-0 shadow-sm rounded-4 p-3 bg-white mb-3">
          <h6 class="fw-bold text-dark mb-2">Payment Option</h6>
          
          <div class="form-check p-2 rounded-3 border mb-2" :class="paymentMethod === 'COD' ? 'bg-success bg-opacity-10 border-success' : ''">
            <input class="form-check-input ms-1" type="radio" id="payCod" value="COD" v-model="paymentMethod">
            <label class="form-check-label ms-2 fw-semibold small text-dark d-flex justify-content-between w-100" for="payCod">
              <span><i class="bi bi-cash-stack text-success me-1"></i> Cash on Delivery (COD)</span>
              <span class="badge bg-light text-dark">Pay to Rider</span>
            </label>
          </div>

          <div class="form-check p-2 rounded-3 border" :class="paymentMethod === 'ONLINE' ? 'bg-success bg-opacity-10 border-success' : ''">
            <input class="form-check-input ms-1" type="radio" id="payOnline" value="ONLINE" v-model="paymentMethod">
            <label class="form-check-label ms-2 fw-semibold small text-dark d-flex justify-content-between w-100" for="payOnline">
              <span><i class="bi bi-credit-card-2-front text-primary me-1"></i> Online Payment / UPI</span>
              <span class="badge bg-primary">Instant</span>
            </label>
          </div>
        </div>

        <!-- Bill Details -->
        <div class="card border-0 shadow-sm rounded-4 p-3 bg-white mb-4">
          <h6 class="fw-bold text-dark mb-2">Bill Summary</h6>
          
          <div class="d-flex justify-content-between py-1 small">
            <span class="text-muted">Item Subtotal</span>
            <span class="text-dark">₹{{ itemsSubtotal }}</span>
          </div>

          <div class="d-flex justify-content-between py-1 small">
            <span class="text-muted">Delivery Partner Fee</span>
            <span class="text-dark">₹{{ deliveryFee }}</span>
          </div>

          <div class="d-flex justify-content-between py-1 small">
            <span class="text-muted">Handling & Govt Taxes</span>
            <span class="text-dark">₹{{ taxes }}</span>
          </div>

          <div class="d-flex justify-content-between pt-2 border-top fw-bold fs-6">
            <span class="text-dark">To Pay</span>
            <span class="text-success">₹{{ grandTotal }}</span>
          </div>
        </div>

        <!-- Place Order Button -->
        <button 
          class="btn btn-success w-100 py-3 rounded-4 fw-bold shadow-lg"
          @click="submitOrder"
          :disabled="ordering"
        >
          <span v-if="ordering" class="spinner-border spinner-border-sm me-1"></span>
          <i v-else class="bi bi-bag-check-fill me-1"></i> Place Order • ₹{{ grandTotal }}
        </button>

      </div>

    </div>
  `,
  data() {
    return {
      ordering: false,
      editAddress: false,
      customerName: 'Shaik Farooq',
      customerPhone: '9988776655',
      address: 'Flat 302, Green Paradise Apts, Chanchalguda, Hyderabad - 500024',
      paymentMethod: 'COD',
      deliveryFee: 25,
      taxes: 12
    };
  },
  computed: {
    cart() {
      return this.$root.cart;
    },
    totalItems() {
      return this.cart.reduce((sum, it) => sum + it.quantity, 0);
    },
    itemsSubtotal() {
      return this.cart.reduce((sum, it) => sum + (it.price * it.quantity), 0);
    },
    grandTotal() {
      return this.itemsSubtotal + this.deliveryFee + this.taxes;
    }
  },
  methods: {
    addToCart(prod) {
      this.$root.addToCart(prod);
    },
    removeFromCart(prod) {
      this.$root.removeFromCart(prod);
    },
    async submitOrder() {
      this.ordering = true;
      try {
        const orderData = {
          customerId: 1,
          storeId: 1,
          customerName: this.customerName,
          customerPhone: this.customerPhone,
          deliveryAddress: this.address,
          items: this.cart,
          totalAmount: this.grandTotal,
          totalMRP: this.itemsSubtotal + 30,
          deliveryFee: this.deliveryFee,
          tax: this.taxes,
          paymentMethod: this.paymentMethod
        };

        const res = await ShopAPI.placeOrder(orderData);
        if (res.success) {
          // Clear cart
          this.$root.clearCart();
          // Navigate to live order tracking
          this.$router.push(`/order-track/${res.order.orderId}`);
        }
      } catch (e) {
        alert(e.message || 'Error placing order');
      } finally {
        this.ordering = false;
      }
    }
  }
};
