// Shop Home Component - Alif Shop
const ShopHome = {
  template: `
    <div>
      <!-- Top Delivery Header -->
      <div class="shop-header p-3">
        <div class="container d-flex justify-content-between align-items-center" style="max-width: 680px;">
          <div class="d-flex align-items-center">
            <div class="p-2 bg-success text-white rounded-3 me-2">
              <i class="bi bi-lightning-charge-fill"></i>
            </div>
            <div>
              <div class="fw-bold text-dark fs-6" style="line-height: 1.1;">Delivery in 10-15 Mins</div>
              <small class="text-muted text-truncate d-block" style="max-width: 200px;">
                Chavni, Dabeerpura, Hyderabad <i class="bi bi-chevron-down"></i>
              </small>
            </div>
          </div>

          <router-link to="/profile" class="btn btn-light rounded-circle p-2">
            <i class="bi bi-person-fill text-dark fs-5"></i>
          </router-link>
        </div>

        <!-- Search Bar -->
        <div class="container mt-2" style="max-width: 680px;">
          <div class="input-group bg-light rounded-3 overflow-hidden border">
            <span class="input-group-text bg-transparent border-0 text-muted"><i class="bi bi-search"></i></span>
            <input type="text" class="form-control bg-transparent border-0 ps-0" placeholder="Search 'milk', 'chips', 'bananas'..." v-model="searchQuery" @input="fetchProducts">
          </div>
        </div>
      </div>

      <div class="container py-3" style="max-width: 680px;">
        
        <!-- Category Filter Pills -->
        <div class="d-flex gap-2 overflow-auto pb-2 mb-3 no-scrollbar">
          <div 
            class="category-pill"
            :class="selectedCategory === '' ? 'active' : ''"
            @click="selectCategory('')"
          >
            All Items
          </div>
          <div 
            v-for="cat in categories" 
            :key="cat.CategoryID" 
            class="category-pill"
            :class="selectedCategory === cat.CategoryID ? 'active' : ''"
            @click="selectCategory(cat.CategoryID)"
          >
            {{ cat.CategoryName }}
          </div>
        </div>

        <!-- Hero Promo Banner -->
        <div class="card border-0 rounded-4 overflow-hidden mb-4 shadow-sm" style="background: linear-gradient(135deg, #0c831f 0%, #15803d 100%);">
          <div class="p-4 text-white">
            <span class="badge bg-warning text-dark fw-bold px-2 py-1 mb-2">QUICK COMMERCE</span>
            <h4 class="fw-bold mb-1">Fresh Groceries to Doorstep</h4>
            <p class="small text-white-50 mb-0">Delivered directly from nearest Dark Store Hub</p>
          </div>
        </div>

        <!-- Products Grid (Connected to PostgreSQL Products & Variants) -->
        <div class="d-flex justify-content-between align-items-center mb-3">
          <h6 class="fw-bold text-dark mb-0">Items in Dark Store ({{ products.length }})</h6>
          <span class="badge bg-success bg-opacity-10 text-success">Live Stock</span>
        </div>

        <div v-if="loading" class="text-center py-5">
          <div class="spinner-border text-success" role="status"></div>
          <div class="small text-muted mt-2">Loading items from PostgreSQL...</div>
        </div>

        <div v-else class="row g-2">
          <div v-for="prod in products" :key="prod.productId" class="col-6 col-md-4">
            <div class="product-card p-2 d-flex flex-column justify-content-between">
              <div>
                <img :src="prod.imageUrl" class="product-img rounded-3 mb-2" :alt="prod.name">
                <div class="badge bg-light text-muted border mb-1 small">{{ prod.unit }}</div>
                <h6 class="fw-bold text-dark text-truncate mb-1" style="font-size: 0.88rem;">{{ prod.name }}</h6>
                <p class="text-muted small text-truncate mb-2" style="font-size: 0.75rem;">{{ prod.description }}</p>
              </div>

              <div class="d-flex justify-content-between align-items-center pt-2 border-top">
                <div>
                  <div class="fw-bold text-dark fs-6">₹{{ prod.price }}</div>
                  <small class="text-muted text-decoration-line-through" style="font-size: 0.7rem;">₹{{ prod.mrp }}</small>
                </div>

                <!-- Add to Cart Quantity Stepper -->
                <div>
                  <div v-if="getCartQty(prod.productId) > 0" class="btn-group btn-group-sm">
                    <button class="btn btn-outline-success px-2 py-0 fw-bold" @click="removeFromCart(prod)">-</button>
                    <button class="btn btn-success px-2 py-0 fw-bold text-white">{{ getCartQty(prod.productId) }}</button>
                    <button class="btn btn-outline-success px-2 py-0 fw-bold" @click="addToCart(prod)">+</button>
                  </div>
                  <button v-else class="btn btn-sm btn-add-cart" @click="addToCart(prod)">
                    ADD
                  </button>
                </div>
              </div>
            </div>
          </div>
        </div>

      </div>

      <!-- Floating Bottom Cart Bar (Appears when items in cart) -->
      <div v-if="cartCount > 0" class="bottom-cart-bar" @click="$router.push('/cart')">
        <div class="d-flex align-items-center">
          <div class="bg-white text-success rounded-circle px-2 py-1 fw-bold me-2 small">
            {{ cartCount }}
          </div>
          <div>
            <div class="fw-bold fs-6">₹{{ cartTotal }}</div>
            <small class="opacity-75" style="font-size: 0.72rem;">Plus ₹25 Delivery</small>
          </div>
        </div>

        <div class="fw-bold small d-flex align-items-center">
          <span>View Cart</span>
          <i class="bi bi-arrow-right ms-1"></i>
        </div>
      </div>
    </div>
  `,
  data() {
    return {
      categories: [],
      products: [],
      selectedCategory: '',
      searchQuery: '',
      loading: true
    };
  },
  computed: {
    cart() {
      return this.$root.cart;
    },
    cartCount() {
      return this.$root.cart.reduce((sum, it) => sum + it.quantity, 0);
    },
    cartTotal() {
      return this.$root.cart.reduce((sum, it) => sum + (it.price * it.quantity), 0);
    }
  },
  async mounted() {
    await this.fetchCategories();
    await this.fetchProducts();
  },
  methods: {
    async fetchCategories() {
      try {
        const res = await ShopAPI.getCategories();
        this.categories = res.categories || [];
      } catch (e) {
        console.warn(e.message);
      }
    },
    async fetchProducts() {
      this.loading = true;
      try {
        const res = await ShopAPI.getProducts(this.selectedCategory, this.searchQuery);
        this.products = res.products || [];
      } catch (e) {
        console.warn(e.message);
      } finally {
        this.loading = false;
      }
    },
    selectCategory(catId) {
      this.selectedCategory = catId;
      this.fetchProducts();
    },
    getCartQty(prodId) {
      const it = this.$root.cart.find(i => i.productId === prodId);
      return it ? it.quantity : 0;
    },
    addToCart(prod) {
      this.$root.addToCart(prod);
    },
    removeFromCart(prod) {
      this.$root.removeFromCart(prod);
    }
  }
};
