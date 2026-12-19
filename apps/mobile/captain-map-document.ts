/** Self-drawn OpenStreetMap tiles, same approach as the Flyvan mobile map. No map API key. */
export function captainMapDocument(tileTemplate: string, dark = false): string {
  const tiles = JSON.stringify(tileTemplate);
  const page = dark ? "#12100E" : "#d7ebf8";
  const panel = dark ? "#1C1917" : "#ffffff";
  const ink = dark ? "#FAF7F2" : "#171717";
  const muted = dark ? "#D6D3D1" : "#64748b";
  const edge = dark ? "#1C1917" : "#ffffff";
  return `<!DOCTYPE html>
<html lang="ar">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1, maximum-scale=1, user-scalable=no" />
<style>
  html, body, #map { margin: 0; height: 100%; background: ${page}; overflow: hidden; touch-action: none; }
  #map { position: relative; }
  #stage { position: absolute; }
  .tiles, .pins { position: absolute; inset: 0; }
  .tiles img { position: absolute; width: 256px; height: 256px; pointer-events: none; }
  .pin {
    position: absolute; margin: 0; border: 2px solid ${edge}; border-radius: 999px; color: #fff;
    font: 700 12px sans-serif; padding: 6px 10px; max-width: 160px; white-space: nowrap;
    overflow: hidden; text-overflow: ellipsis; box-shadow: 0 2px 8px rgba(15,39,66,.28);
  }
  .tools { position: absolute; top: 12px; left: 12px; display: flex; flex-direction: column; gap: 8px; z-index: 3; }
  .tools button {
    width: 44px; height: 44px; border: 0; border-radius: 14px; background: ${panel}; color: ${ink};
    font-size: 24px; box-shadow: 0 8px 24px rgba(15,39,66,.16);
  }
  #card {
    position: absolute; z-index: 4; width: 180px; transform: translate(-50%, calc(-100% - 14px));
    background: ${panel}; color: ${ink}; border-radius: 12px; padding: 10px; box-shadow: 0 8px 24px rgba(0,0,0,.16);
    font-family: sans-serif;
  }
  #card[hidden] { display: none; }
  #card strong { display: block; font-size: 14px; }
  #card p { margin: 4px 0; color: ${muted}; font-size: 12px; }
  #card button {
    width: 100%; height: 34px; border: 0; border-radius: 8px; background: #C2410C; color: #fff; font-weight: 700;
  }
  .credit { position: absolute; right: 8px; bottom: 8px; margin: 0; color: ${muted}; font: 11px sans-serif; }
</style>
</head>
<body>
<div id="map">
  <div id="stage">
    <div class="tiles" id="tiles"></div>
    <div class="pins" id="pins"></div>
  </div>
  <div class="tools">
    <button type="button" id="zoom-in" aria-label="تكبير">+</button>
    <button type="button" id="zoom-out" aria-label="تصغير">−</button>
  </div>
  <div id="card" hidden>
    <strong data-name></strong>
    <p data-meta></p>
    <button type="button" id="assign">إسناد طلب</button>
  </div>
  <p class="credit">© OpenStreetMap</p>
</div>
<script>
  const TILE = ${tiles};
  const state = { lat: 33.5138, lng: 36.2765, zoom: 12 };
  const map = document.getElementById("map");
  const stage = document.getElementById("stage");
  const tiles = document.getElementById("tiles");
  const pins = document.getElementById("pins");
  const card = document.getElementById("card");
  const tileNodes = new Map();
  let captains = [];
  let focusId = null;
  let fitted = false;
  let frame = 0;
  let gesture = null;

  function clamp(value, min, max) { return Math.max(min, Math.min(max, value)); }
  function project(lat, lng, zoom) {
    const scale = 256 * 2 ** zoom;
    const x = ((lng + 180) / 360) * scale;
    const sine = Math.sin((lat * Math.PI) / 180);
    const y = (0.5 - Math.log((1 + sine) / (1 - sine)) / (4 * Math.PI)) * scale;
    return { x, y };
  }
  function unproject(x, y, zoom) {
    const scale = 256 * 2 ** zoom;
    const lng = (x / scale) * 360 - 180;
    const north = Math.PI - (2 * Math.PI * y) / scale;
    const lat = (180 / Math.PI) * Math.atan(Math.sinh(north));
    return { lat, lng };
  }
  function size() {
    return { width: map.clientWidth || 360, height: map.clientHeight || 640 };
  }
  function requestDraw() {
    if (frame) return;
    frame = requestAnimationFrame(() => { frame = 0; draw(); });
  }
  function post(payload) {
    if (window.ReactNativeWebView) {
      window.ReactNativeWebView.postMessage(JSON.stringify(payload));
    }
  }
  function colorOf(pin) {
    if (pin.activeOrderCount > 0) return "#C2410C";
    return pin.availability === "AVAILABLE" ? "#15803D" : "#64748B";
  }
  function placeCard(point) {
    const pin = captains.find((item) => item.id === focusId);
    if (!pin || !point) {
      card.hidden = true;
      return;
    }
    const box = size();
    card.hidden = false;
    card.style.left = clamp(point.x, 96, box.width - 96) + "px";
    card.style.top = clamp(point.y, 88, box.height - 24) + "px";
    card.querySelector("[data-name]").textContent = pin.displayName || "كابتن";
    const stateLabel = pin.availability === "AVAILABLE" ? "متاح" : "غير متاح";
    card.querySelector("[data-meta]").textContent = stateLabel + " · طلبات جارية " + pin.activeOrderCount;
  }
  function draw() {
    const box = size();
    const cover = Math.ceil(Math.hypot(box.width, box.height));
    stage.style.width = cover + "px";
    stage.style.height = cover + "px";
    stage.style.left = ((box.width - cover) / 2) + "px";
    stage.style.top = ((box.height - cover) / 2) + "px";
    const tileZ = clamp(Math.round(state.zoom) + 1, 1, 19);
    const scale = 2 ** (state.zoom - tileZ);
    const center = project(state.lat, state.lng, tileZ);
    const left = center.x - cover / (2 * scale);
    const top = center.y - cover / (2 * scale);
    const tileCount = 2 ** tileZ;
    const x0 = Math.floor(left / 256);
    const y0 = Math.floor(top / 256);
    const x1 = Math.floor((left + cover / scale) / 256);
    const y1 = Math.floor((top + cover / scale) / 256);
    const needed = new Set();
    const tileSize = 256 * scale;
    for (let x = x0; x <= x1; x += 1) {
      for (let y = y0; y <= y1; y += 1) {
        if (y < 0 || y >= tileCount) continue;
        const wrapped = ((x % tileCount) + tileCount) % tileCount;
        const key = tileZ + "/" + wrapped + "/" + y;
        needed.add(key);
        let image = tileNodes.get(key);
        if (!image) {
          image = document.createElement("img");
          image.alt = "";
          image.draggable = false;
          image.src = TILE.replace("{z}", String(tileZ)).replace("{x}", String(wrapped)).replace("{y}", String(y));
          tiles.appendChild(image);
          tileNodes.set(key, image);
        }
        image.style.width = tileSize + "px";
        image.style.height = tileSize + "px";
        image.style.left = ((x * 256 - left) * scale) + "px";
        image.style.top = ((y * 256 - top) * scale) + "px";
      }
    }
    for (const [key, image] of tileNodes) {
      if (!needed.has(key)) {
        image.remove();
        tileNodes.delete(key);
      }
    }
    pins.replaceChildren();
    let focusPoint = null;
    for (const pin of captains) {
      const projected = project(pin.latitude, pin.longitude, tileZ);
      const x = (projected.x - left) * scale;
      const y = (projected.y - top) * scale;
      const button = document.createElement("button");
      button.type = "button";
      button.className = "pin";
      button.style.left = x + "px";
      button.style.top = y + "px";
      button.style.transform = "translate(-50%, -50%)";
      button.style.background = colorOf(pin);
      button.textContent = pin.displayName || "كابتن";
      button.addEventListener("pointerdown", (event) => event.stopPropagation());
      button.addEventListener("click", (event) => {
        event.stopPropagation();
        focusId = pin.id;
        state.lat = pin.latitude;
        state.lng = pin.longitude;
        state.zoom = Math.max(state.zoom, 15);
        post({ type: "select", id: pin.id });
        requestDraw();
      });
      pins.appendChild(button);
      if (pin.id === focusId) focusPoint = { x: x + (box.width - cover) / 2, y: y + (box.height - cover) / 2 };
    }
    placeCard(focusPoint);
  }
  function fit(rows) {
    if (!rows.length) return;
    let minLat = rows[0].latitude, maxLat = rows[0].latitude, minLng = rows[0].longitude, maxLng = rows[0].longitude;
    for (const pin of rows) {
      minLat = Math.min(minLat, pin.latitude);
      maxLat = Math.max(maxLat, pin.latitude);
      minLng = Math.min(minLng, pin.longitude);
      maxLng = Math.max(maxLng, pin.longitude);
    }
    state.lat = (minLat + maxLat) / 2;
    state.lng = (minLng + maxLng) / 2;
    const box = size();
    for (let zoom = 16; zoom >= 4; zoom -= 1) {
      const a = project(minLat, minLng, zoom);
      const b = project(maxLat, maxLng, zoom);
      if (Math.abs(a.x - b.x) < box.width - 48 && Math.abs(a.y - b.y) < box.height - 48) {
        state.zoom = zoom;
        break;
      }
    }
  }
  window.setPins = function (rows) {
    captains = Array.isArray(rows) ? rows : [];
    if (!fitted && captains.length) {
      fitted = true;
      fit(captains);
    }
    if (focusId && !captains.some((pin) => pin.id === focusId)) focusId = null;
    requestDraw();
  };
  window.focusCaptain = function (id) {
    const pin = captains.find((item) => item.id === id);
    if (!pin) return;
    focusId = id;
    state.lat = pin.latitude;
    state.lng = pin.longitude;
    state.zoom = Math.max(state.zoom, 15);
    requestDraw();
  };
  document.getElementById("assign").addEventListener("click", () => {
    if (focusId) post({ type: "assign", id: focusId });
  });
  for (const node of [document.querySelector(".tools"), card]) {
    node.addEventListener("pointerdown", (event) => event.stopPropagation());
  }
  document.getElementById("zoom-in").addEventListener("click", () => {
    state.zoom = clamp(state.zoom + 1, 3, 18);
    requestDraw();
  });
  document.getElementById("zoom-out").addEventListener("click", () => {
    state.zoom = clamp(state.zoom - 1, 3, 18);
    requestDraw();
  });
  map.addEventListener("pointerdown", (event) => {
    map.setPointerCapture(event.pointerId);
    gesture = { x: event.clientX, y: event.clientY, lat: state.lat, lng: state.lng, zoom: state.zoom };
  });
  map.addEventListener("pointermove", (event) => {
    if (!gesture || !map.hasPointerCapture(event.pointerId)) return;
    const zoom = gesture.zoom;
    const start = project(gesture.lat, gesture.lng, zoom);
    const next = unproject(start.x - (event.clientX - gesture.x), start.y - (event.clientY - gesture.y), zoom);
    state.lat = next.lat;
    state.lng = next.lng;
    requestDraw();
  });
  map.addEventListener("pointerup", () => { gesture = null; });
  requestDraw();
</script>
</body>
</html>`;
}
