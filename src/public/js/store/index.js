window.AlifStore = (function () {
  const savedAuth = JSON.parse(localStorage.getItem('alifmart_auth') || 'null');
  const savedCart = JSON.parse(localStorage.getItem('alifmart_cart') || '[]');
  const savedLocation = JSON.parse(localStorage.getItem('alifmart_location') || 'null');

  let sessionId = localStorage.getItem('alifmart_session_id');
  if (!sessionId) {
    sessionId = 'sess_' + Math.random().toString(36).slice(2) + Date.now().toString(36);
    localStorage.setItem('alifmart_session_id', sessionId);
  }

  const store = Vuex.createStore({
    state() {
      return {
        sessionId,
        auth: {
          token: localStorage.getItem('alifmart_token') || (savedAuth && savedAuth.token) || '',
          customer: (savedAuth && savedAuth.customer) || {
            customerID: 1,
            name: 'Rafiq Ahmed',
            email: 'rafiq@alifmart.in',
            phone: '9876543210',
            avatarUrl: 'http://localhost:9000/user-avatars/avatar-rafiq.svg'
          }
        },
        location: savedLocation || {
          lat: 17.3890,
          lng: 78.4620,
          label: 'Home (Chanchalguda)',
          addressLine1: '14-8-102 Chavni Main Road, Dabeerpura',
          serviceable: true,
          distanceKm: 0.8,
          radiusKm: 3.1,
          activeWarehouse: {
            warehouseID: 1,
            name: 'Chanchalguda Dark Store',
            address: 'Chanchalguda Main Rd, Hyderabad',
            lat: 17.3841,
            lng: 78.4564
          },
          message: 'Delivering in 10 mins from Chanchalguda Dark Store (0.8 km away)'
        },
        cart: {
          items: savedCart
        },
        kafkaTracking: {
          connected: false,
          lastEventAt: null,
          orders: {}
        },
        notificationsUnread: 2,
        locationModalOpen: false,
        replacementDraft: JSON.parse(localStorage.getItem('alifmart_replacement_draft') || 'null')
      };
    },

    getters: {
      isAuthenticated(state) {
        return Boolean(state.auth.customer && state.auth.customer.customerID);
      },
      customerId(state) {
        return state.auth.customer ? state.auth.customer.customerID : 1;
      },
      activeWarehouseId(state) {
        return state.location.activeWarehouse ? state.location.activeWarehouse.warehouseID : 1;
      },
      isServiceable(state) {
        return Boolean(state.location.serviceable && state.location.activeWarehouse);
      },
      cartCount(state) {
        return state.cart.items.reduce((sum, it) => sum + (it.qty || 0), 0);
      },
      cartSubtotal(state) {
        return state.cart.items.reduce((sum, it) => sum + (it.price || 0) * (it.qty || 0), 0);
      },
      itemQtyInCart: (state) => (variantID) => {
        const found = state.cart.items.find((i) => Number(i.variantID) === Number(variantID));
        return found ? found.qty : 0;
      }
    },

    mutations: {
      SET_LOCATION(state, payload) {
        state.location = { ...state.location, ...payload };
        localStorage.setItem('alifmart_location', JSON.stringify(state.location));
      },
      SET_LOCATION_MODAL(state, open) {
        state.locationModalOpen = Boolean(open);
      },
      SET_AUTH(state, { token, customer }) {
        state.auth = { token: token || '', customer: customer || null };
        if (token) localStorage.setItem('alifmart_token', token);
        else localStorage.removeItem('alifmart_token');
        localStorage.setItem('alifmart_auth', JSON.stringify(state.auth));
      },
      LOGOUT(state) {
        state.auth = { token: '', customer: null };
        localStorage.removeItem('alifmart_token');
        localStorage.removeItem('alifmart_auth');
      },
      SET_CART(state, items) {
        state.cart.items = items || [];
        localStorage.setItem('alifmart_cart', JSON.stringify(state.cart.items));
      },
      SET_TRACKING_SNAPSHOT(state, { orderId, data, connected }) {
        state.kafkaTracking.connected = Boolean(connected);
        state.kafkaTracking.lastEventAt = new Date().toISOString();
        state.kafkaTracking.orders = {
          ...state.kafkaTracking.orders,
          [String(orderId)]: data
        };
      },
      SET_REPLACEMENT_DRAFT(state, draft) {
        state.replacementDraft = draft;
        if (draft) localStorage.setItem('alifmart_replacement_draft', JSON.stringify(draft));
        else localStorage.removeItem('alifmart_replacement_draft');
      },
      SET_UNREAD_COUNT(state, count) {
        state.notificationsUnread = count;
      }
    },

    actions: {
      async resolveWarehouseByCoords({ commit, state }, { lat, lng, label, addressLine1 }) {
        const query = `
          query NearestWarehouse($lat: Float!, $lng: Float!) {
            nearestWarehouse(lat: $lat, lng: $lng) {
              serviceable
              radiusKm
              distanceKm
              message
              warehouse {
                warehouseID
                name
                address
                lat
                lng
                status
                distanceKm
              }
            }
          }
        `;
        const data = await window.AlifGraphQL.request(query, { lat: Number(lat), lng: Number(lng) });
        const res = data.nearestWarehouse;
        commit('SET_LOCATION', {
          lat: Number(lat),
          lng: Number(lng),
          label: label || state.location.label,
          addressLine1: addressLine1 || state.location.addressLine1,
          serviceable: res.serviceable,
          distanceKm: res.distanceKm,
          radiusKm: res.radiusKm,
          activeWarehouse: res.warehouse,
          message: res.message
        });
        return res;
      },

      async syncCartToRedis({ state }) {
        try {
          await window.AlifGraphQL.request(
            `mutation SyncCart($sessionID: String!, $warehouseID: Int!, $items: [CartItemInput!]!) {
              syncSessionCart(sessionID: $sessionID, warehouseID: $warehouseID, items: $items)
            }`,
            {
              sessionID: state.sessionId,
              warehouseID: state.location.activeWarehouse ? state.location.activeWarehouse.warehouseID : 1,
              items: state.cart.items.map((i) => ({
                productID: i.productID,
                variantID: i.variantID,
                qty: i.qty
              }))
            }
          );
        } catch (err) {}
      },

      addToCart({ commit, state, dispatch }, product) {
        if (!state.location.serviceable) return;
        const maxStock = Number(product.stockQty ?? 0);
        if (maxStock <= 0) return;

        const items = [...state.cart.items];
        const idx = items.findIndex((i) => Number(i.variantID) === Number(product.variantID));
        if (idx >= 0) {
          if (items[idx].qty < maxStock) {
            items[idx] = { ...items[idx], qty: items[idx].qty + 1, stockQty: maxStock };
          }
        } else {
          items.push({
            productID: product.productID,
            variantID: product.variantID,
            name: product.name,
            unit: product.unit,
            price: product.salePrice || product.price,
            mrp: product.mrp || product.salePrice,
            imageUrl: product.imageUrl,
            stockQty: maxStock,
            qty: 1
          });
        }
        commit('SET_CART', items);
        dispatch('syncCartToRedis');
      },

      decrementCart({ commit, state, dispatch }, variantID) {
        const items = [...state.cart.items];
        const idx = items.findIndex((i) => Number(i.variantID) === Number(variantID));
        if (idx === -1) return;
        if (items[idx].qty > 1) {
          items[idx] = { ...items[idx], qty: items[idx].qty - 1 };
        } else {
          items.splice(idx, 1);
        }
        commit('SET_CART', items);
        dispatch('syncCartToRedis');
      },

      clearCart({ commit, dispatch }) {
        commit('SET_CART', []);
        dispatch('syncCartToRedis');
      }
    }
  });

  return store;
})();
