window.AlifComponents = window.AlifComponents || {};

window.AlifComponents.TrackingMap = {
  template: '#tpl-tracking-map',
  props: {
    warehouseLat: { type: Number, default: 17.3841 },
    warehouseLng: { type: Number, default: 78.4564 },
    warehouseName: { type: String, default: 'Dark Store' },
    customerLat: { type: Number, default: 17.3890 },
    customerLng: { type: Number, default: 78.4620 },
    customerAddress: { type: String, default: 'Delivery Location' },
    riderLat: { type: Number, default: null },
    riderLng: { type: Number, default: null },
    riderName: { type: String, default: 'Delivery Partner' },
    stage: { type: String, default: 'PLACED' }
  },
  setup(props) {
    const mapEl = Vue.ref(null);
    const resolvedLocationName = Vue.ref('');
    const geocoding = Vue.ref(false);
    let map = null;
    let whMarker = null;
    let custMarker = null;
    let riderMarker = null;
    let routeLine = null;
    let lastGeocodedKey = '';
    let geocodeTimer = null;

    const focusLat = Vue.computed(() => {
      if (props.riderLat != null && props.riderLng != null && props.stage !== 'DELIVERED') {
        return Number(props.riderLat);
      }
      return Number(props.customerLat || 17.389);
    });

    const focusLng = Vue.computed(() => {
      if (props.riderLat != null && props.riderLng != null && props.stage !== 'DELIVERED') {
        return Number(props.riderLng);
      }
      return Number(props.customerLng || 78.462);
    });

    const osmMapUrl = Vue.computed(() => {
      return `https://www.openstreetmap.org/?mlat=${focusLat.value}&mlon=${focusLng.value}#map=16/${focusLat.value}/${focusLng.value}`;
    });

    const nominatimUrl = Vue.computed(() => {
      return `https://nominatim.openstreetmap.org/ui/reverse.html?lat=${focusLat.value}&lon=${focusLng.value}`;
    });

    async function reverseGeocode(lat, lng) {
      if (!Number.isFinite(lat) || !Number.isFinite(lng)) return;
      const key = `${lat.toFixed(3)},${lng.toFixed(3)}`;
      if (key === lastGeocodedKey) return;
      lastGeocodedKey = key;
      geocoding.value = true;
      try {
        const res = await fetch(`/api/nominatim/reverse?lat=${encodeURIComponent(lat)}&lon=${encodeURIComponent(lng)}`);
        if (res.ok) {
          const data = await res.json();
          if (data && data.display_name) {
            resolvedLocationName.value = data.display_name;
          }
        }
      } catch (err) {
        // Ignore network errors and keep coordinate display
      } finally {
        geocoding.value = false;
      }
    }

    function scheduleGeocode(lat, lng) {
      clearTimeout(geocodeTimer);
      geocodeTimer = setTimeout(() => reverseGeocode(lat, lng), 350);
    }

    function createPinIcon(color, iconClass, label) {
      return L.divIcon({
        className: 'am-leaflet-pin',
        html: `<div style="background:${color};color:#fff;border:2px solid #fff;border-radius:999px;padding:4px 8px;font-size:11px;font-weight:700;white-space:nowrap;box-shadow:0 3px 10px rgba(0,0,0,0.28);display:inline-flex;align-items:center;gap:4px;"><i class="${iconClass}"></i><span>${label}</span></div>`,
        iconSize: [0, 0],
        iconAnchor: [14, 14]
      });
    }

    function renderOrUpdateMap() {
      if (!mapEl.value || typeof window.L === 'undefined') return;
      const wLat = Number(props.warehouseLat ?? 17.3841);
      const wLng = Number(props.warehouseLng ?? 78.4564);
      const cLat = Number(props.customerLat ?? 17.3890);
      const cLng = Number(props.customerLng ?? 78.4620);
      const hasRider = props.riderLat != null && props.riderLng != null && Number.isFinite(Number(props.riderLat)) && Number.isFinite(Number(props.riderLng));
      const rLat = hasRider ? Number(props.riderLat) : null;
      const rLng = hasRider ? Number(props.riderLng) : null;

      if (!map) {
        map = L.map(mapEl.value, { zoomControl: true }).setView([focusLat.value, focusLng.value], 15);
        L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
          maxZoom: 19,
          attribution: '&copy; OpenStreetMap contributors'
        }).addTo(map);
      }

      if (!whMarker) {
        whMarker = L.marker([wLat, wLng], { icon: createPinIcon('#0f172a', 'fas fa-warehouse', 'Store') })
          .addTo(map)
          .bindPopup(`<strong>${props.warehouseName || 'Dark Store'}</strong>`);
      } else {
        whMarker.setLatLng([wLat, wLng]);
      }

      if (!custMarker) {
        custMarker = L.marker([cLat, cLng], { icon: createPinIcon('#dc2626', 'fas fa-home', 'You') })
          .addTo(map)
          .bindPopup(`<strong>Delivery Drop</strong><br>${props.customerAddress || ''}`);
      } else {
        custMarker.setLatLng([cLat, cLng]);
      }

      const pathPoints = [[wLat, wLng]];
      if (hasRider) {
        if (!riderMarker) {
          riderMarker = L.marker([rLat, rLng], { icon: createPinIcon('#0c831f', 'fas fa-motorcycle', 'Rider') })
            .addTo(map)
            .bindPopup(`<strong>${props.riderName || 'Delivery Partner'}</strong>`);
        } else {
          riderMarker.setLatLng([rLat, rLng]);
        }
        pathPoints.push([rLat, rLng]);
      }
      pathPoints.push([cLat, cLng]);

      if (routeLine) {
        routeLine.setLatLngs(pathPoints);
      } else {
        routeLine = L.polyline(pathPoints, {
          color: '#0c831f',
          weight: 4,
          opacity: 0.85,
          dashArray: '8, 6'
        }).addTo(map);
      }

      const bounds = L.latLngBounds(pathPoints);
      if (bounds.isValid()) {
        map.fitBounds(bounds, { padding: [42, 42], maxZoom: 16 });
      }
      setTimeout(() => map && map.invalidateSize(), 120);

      scheduleGeocode(focusLat.value, focusLng.value);
    }

    Vue.onMounted(() => {
      renderOrUpdateMap();
    });

    Vue.watch(
      () => [props.warehouseLat, props.warehouseLng, props.customerLat, props.customerLng, props.riderLat, props.riderLng, props.stage],
      () => renderOrUpdateMap()
    );

    Vue.onUnmounted(() => {
      clearTimeout(geocodeTimer);
      if (map) {
        map.remove();
        map = null;
      }
    });

    return {
      mapEl,
      focusLat,
      focusLng,
      resolvedLocationName,
      geocoding,
      osmMapUrl,
      nominatimUrl
    };
  }
};
