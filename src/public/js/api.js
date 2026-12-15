const ShopAPI = {
  baseUrl: window.location.origin,

  async request(endpoint, options = {}) {
    const headers = { 'Content-Type': 'application/json', ...(options.headers || {}) };
    const res = await fetch(`${this.baseUrl}${endpoint}`, { ...options, headers });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Request failed');
    return data;
  },

  getCategories() {
    return this.request('/api/catalog/categories');
  },

  getProducts(categoryId = '', search = '') {
    let url = `/api/catalog/products?categoryId=${categoryId}&q=${encodeURIComponent(search)}`;
    return this.request(url);
  },

  placeOrder(orderData) {
    return this.request('/api/orders', {
      method: 'POST',
      body: JSON.stringify(orderData)
    });
  },

  getCustomerOrders(customerId) {
    return this.request(`/api/orders/customer/${customerId}`);
  }
};
