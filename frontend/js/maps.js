/* Mapas con Leaflet: ubicaciones y recorridos recibidos del servicio de rutas. */
(() => {
  const maps = new WeakMap();
  const active = new Set();
  function removeMap(container) {
    const map=maps.get(container);if(!map)return;
    map.stop();map.remove();maps.delete(container);active.delete(map);
  }
  function dispose(root) {
    for(const map of [...active]){const container=map.getContainer();if(container===root||root?.contains(container))removeMap(container);}
  }
  function canvas(container) {
    if (typeof container === 'string') container = document.querySelector(container);
    if (!container) throw new Error('No se encontró el contenedor del mapa.');
    removeMap(container);
    container.replaceChildren();
    container.style.minHeight = '320px';
    if (!window.L) { container.textContent = 'No se pudo cargar el mapa. Recargue la página para reintentar.'; return null; }
    const map = L.map(container, { scrollWheelZoom: false,zoomControl:false,zoomAnimation:false,fadeAnimation:false,markerZoomAnimation:false }).setView([-15.8402, -70.0219], 13);
    L.control.zoom({zoomInTitle:'Acercar mapa',zoomOutTitle:'Alejar mapa'}).addTo(map);
    L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19, attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors' }).addTo(map);
    maps.set(container, map);
    active.add(map);
    setTimeout(() => {if(container.isConnected&&maps.get(container)===map)map.invalidateSize();}, 120);
    return map;
  }
  function markerIcon(label, color) {
    const icon = document.createElement('span');
    icon.className = 'rea-map-marker';
    icon.textContent = label;
    icon.style.cssText = `display:grid;place-items:center;width:32px;height:32px;background:${color};border:3px solid white;border-radius:50%;color:white;box-shadow:0 3px 12px #0004;font:700 14px sans-serif`;
    return L.divIcon({ html: icon, className: '', iconSize: [32,32], iconAnchor: [16,16] });
  }
  // readonly: solo muestra el punto (perfil), sin mover el marcador ni tocar el mapa.
  function mountPicker(container, { latitud, longitud, onChange, readonly = false } = {}) {
    const map = canvas(container);
    if (!map) return { setPosition() {}, getPosition: () => null, destroy() {} };
    let pin = null;
    let position = null;
    function setPosition(lat, lng) {
      if (!Number.isFinite(Number(lat)) || !Number.isFinite(Number(lng))) return;
      position = { latitud: Number(lat), longitud: Number(lng) };
      if (!pin) {
        pin = L.marker([lat,lng], { draggable: !readonly, icon: markerIcon('●','#087f5b') }).addTo(map);
        pin.on('dragend', () => { const point = pin.getLatLng(); setPosition(point.lat, point.lng); });
      } else pin.setLatLng([lat,lng]);
      map.setView([lat,lng], Math.max(15,map.getZoom()));
      onChange?.(position);
    }
    if (!readonly) map.on('click', event => setPosition(event.latlng.lat, event.latlng.lng));
    if (latitud !== null && latitud !== undefined && latitud !== '' && longitud !== null && longitud !== undefined && longitud !== '') setPosition(latitud,longitud);
    return { map, setPosition, getPosition: () => position, destroy: () => removeMap(map.getContainer()) };
  }
  // A: lugar de recojo (donante) · B: beneficiaria.
  function showPlaces(container, route) {
    const map = canvas(container);
    if (!map) return null;
    const valid = point => point && point.latitud !== '' && point.longitud !== '' && point.latitud != null && point.longitud != null && Number.isFinite(Number(point.latitud)) && Number.isFinite(Number(point.longitud));
    if (!valid(route?.origen) || !valid(route?.destino)) {
      removeMap(map.getContainer());
      if (typeof container === 'string') container = document.querySelector(container);
      container.textContent = 'Falta marcar alguna de las ubicaciones en el mapa.';
      return null;
    }
    const popup=(label,point)=>{const node=document.createElement('div');const strong=document.createElement('strong');strong.textContent=`${label} · ${point.nombre||''}`;node.append(strong);if(point.direccion){const p=document.createElement('p');p.textContent=point.direccion;node.append(p);}return node;};
    L.marker([route.origen.latitud, route.origen.longitud], { icon: markerIcon('A','#087f5b'),title:'A · Lugar de recojo' }).addTo(map).bindPopup(popup('A · Lugar de recojo',route.origen));
    L.marker([route.destino.latitud, route.destino.longitud], { icon: markerIcon('B','#ef8d3c'),title:'B · Beneficiaria' }).addTo(map).bindPopup(popup('B · Beneficiaria',route.destino));
    const points = L.latLngBounds([[route.origen.latitud, route.origen.longitud], [route.destino.latitud, route.destino.longitud]]);
    map.fitBounds(points, { padding: [45,45], maxZoom: 16, animate:false });
    return map;
  }
  window.REAMaps = { mountPicker, showPlaces, dispose };
})();
