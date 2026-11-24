import { useEffect, useRef, useState } from "react";
import { Modal, Pressable, ScrollView, StyleSheet, View } from "react-native";
import { WebView } from "react-native-webview";
import { io } from "socket.io-client";
import type { CaptainMapPin, OrderListItem } from "@delivery/shared";
import { apiFetch } from "./api";
import { apiUrl, type Session } from "./session";
import { RtlHost } from "./rtl";
import { theme } from "./theme";

const FRESH_MS = 90_000;

function freshPins(pins: CaptainMapPin[]): CaptainMapPin[] {
  const now = Date.now();
  return pins.filter((pin) => {
    const at = Date.parse(pin.at);
    return Number.isFinite(at) && now - at <= FRESH_MS;
  });
}
import { Text } from "./typography";

const MAP_HTML = `<!DOCTYPE html>
<html lang="ar">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1, maximum-scale=1" />
<link rel="stylesheet" href="https://unpkg.com/leaflet@1.9.4/dist/leaflet.css" />
<style>
  html, body, #map { margin: 0; height: 100%; background: #e7e5e4; }
  .leaflet-control-attribution { font-size: 10px; }
  .captain-pin-wrap { background: transparent; border: 0; }
  .captain-pin {
    box-sizing: border-box;
    display: flex;
    align-items: center;
    justify-content: center;
    width: 100%;
    height: 100%;
    padding: 0 10px;
    border: 2px solid #fff;
    border-radius: 999px;
    color: #fff;
    font-size: 12px;
    font-weight: 700;
    line-height: 1;
    white-space: nowrap;
    box-shadow: 0 1px 4px rgba(0,0,0,.35);
  }
  #card {
    position: absolute;
    z-index: 600;
    width: 180px;
    transform: translate(-50%, calc(-100% - 26px));
    background: #fff;
    border-radius: 12px;
    padding: 10px;
    box-shadow: 0 8px 24px rgba(0,0,0,.16);
    font-family: sans-serif;
  }
  #card[hidden] { display: none; }
  #card strong { display: block; font-size: 14px; }
  #card p { margin: 4px 0; color: #64748b; font-size: 12px; }
  #card button {
    width: 100%;
    height: 34px;
    border: 0;
    border-radius: 8px;
    background: #C2410C;
    color: #fff;
    font-weight: 700;
  }
</style>
</head>
<body>
<div id="map"></div>
<div id="card" hidden>
  <strong data-name></strong>
  <p data-meta></p>
  <button type="button" id="assign">إسناد طلب</button>
</div>
<script src="https://unpkg.com/leaflet@1.9.4/dist/leaflet.js"></script>
<script>
  const queued = [];
  let map = null;
  let layer = null;
  let pinsNow = [];
  let focusId = null;
  let fitted = false;
  function colorOf(pin) {
    if (pin.activeOrderCount > 0) return "#C2410C";
    return pin.availability === "AVAILABLE" ? "#15803D" : "#64748B";
  }
  function post(payload) {
    if (window.ReactNativeWebView) {
      window.ReactNativeWebView.postMessage(JSON.stringify(payload));
    }
  }
  function placeCard() {
    const card = document.getElementById("card");
    const pin = pinsNow.find((item) => item.id === focusId);
    if (!card || !map || !pin) {
      if (card) card.hidden = true;
      return;
    }
    const point = map.latLngToContainerPoint([pin.latitude, pin.longitude]);
    card.hidden = false;
    card.style.left = point.x + "px";
    card.style.top = point.y + "px";
    card.querySelector("[data-name]").textContent = pin.displayName || "كابتن";
    const state = pin.availability === "AVAILABLE" ? "متاح" : "غير متاح";
    card.querySelector("[data-meta]").textContent =
      state + " · طلبات جارية " + pin.activeOrderCount;
  }
  function draw(pins) {
    if (!map || !window.L) return;
    pinsNow = pins || [];
    if (layer) layer.remove();
    layer = L.layerGroup().addTo(map);
    const bounds = [];
    for (const pin of pinsNow) {
      const name = String(pin.displayName || "كابتن").trim();
      const safe = name.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
      const width = Math.max(84, Math.min(220, name.length * 13 + 28));
      const height = 36;
      const marker = L.marker([pin.latitude, pin.longitude], {
        icon: L.divIcon({
          className: "captain-pin-wrap",
          html: '<div class="captain-pin" style="background:' + colorOf(pin) + '">' + safe + "</div>",
          iconSize: [width, height],
          iconAnchor: [width / 2, height / 2]
        }),
        keyboard: false
      });
      marker.on("click", () => {
        focusId = pin.id;
        map.flyTo([pin.latitude, pin.longitude], 16);
        placeCard();
        post({ type: "select", id: pin.id });
      });
      marker.addTo(layer);
      bounds.push([pin.latitude, pin.longitude]);
    }
    if (!fitted && bounds.length > 0) {
      fitted = true;
      if (bounds.length === 1) map.setView(bounds[0], 16);
      else map.fitBounds(bounds, { padding: [28, 28] });
    }
    placeCard();
  }
  window.focusCaptain = function (id) {
    const pin = pinsNow.find((item) => item.id === id);
    if (!pin || !map) return;
    focusId = id;
    map.flyTo([pin.latitude, pin.longitude], 16);
    placeCard();
  };
  window.setPins = function (pins) {
    if (!map) {
      queued.splice(0, queued.length, ...(pins || []));
      return;
    }
    draw(pins || []);
  };
  document.getElementById("assign").addEventListener("click", () => {
    if (focusId) post({ type: "assign", id: focusId });
  });
  if (window.L) {
    map = L.map("map", { zoomControl: true }).setView([33.5138, 36.2765], 12);
    L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
      attribution: "&copy; OpenStreetMap"
    }).addTo(map);
    map.on("move zoom", placeCard);
    if (queued.length) draw(queued);
  }
</script>
</body>
</html>`;

export function CaptainMapPage({
  session,
  onSession,
}: {
  session: Session;
  onSession: (session: Session) => void;
}) {
  const webRef = useRef<WebView>(null);
  const [pins, setPins] = useState<CaptainMapPin[]>([]);
  const [ready, setReady] = useState(false);
  const [error, setError] = useState("");
  const [focusId, setFocusId] = useState<string | null>(null);
  const [assignFor, setAssignFor] = useState<CaptainMapPin | null>(null);
  const [orders, setOrders] = useState<OrderListItem[]>([]);
  const [assignError, setAssignError] = useState("");
  const [assignPending, setAssignPending] = useState(false);
  const sessionRef = useRef(session);
  sessionRef.current = session;

  useEffect(() => {
    let active = true;
    async function load() {
      const response = await apiFetch(
        sessionRef.current,
        "/captains/locations",
        {
          method: "GET",
          headers: { "cache-control": "no-store" },
        },
        onSession,
      );
      if (!active) {
        return;
      }
      if (!response?.ok) {
        setError("تعذر تحميل مواقع الكباتن");
        return;
      }
      const body: unknown = await response.json();
      const rows =
        body &&
        typeof body === "object" &&
        "captains" in body &&
        Array.isArray(body.captains)
          ? (body.captains as CaptainMapPin[])
          : [];
      setPins(freshPins(rows));
      setError("");
    }
    void load();
    const timer = setInterval(() => {
      void load();
    }, 60_000);
    const socket = io(apiUrl(), {
      auth: { token: session.accessToken },
      reconnection: true,
    });
    socket.on("captain.location", (pin: CaptainMapPin) => {
      if (!pin || typeof pin.id !== "string") {
        return;
      }
      setPins((current) =>
        freshPins([...current.filter((item) => item.id !== pin.id), pin]),
      );
    });
    return () => {
      active = false;
      clearInterval(timer);
      socket.close();
    };
  }, [session.accessToken, onSession]);

  useEffect(() => {
    if (!ready) {
      return;
    }
    webRef.current?.injectJavaScript(
      `window.setPins(${JSON.stringify(pins)}); true;`,
    );
  }, [pins, ready]);

  const active = pins.filter((pin) => pin.availability === "AVAILABLE");
  const focused = pins.find((pin) => pin.id === focusId) ?? null;

  function focusCaptain(id: string) {
    setFocusId(id);
    webRef.current?.injectJavaScript(
      `window.focusCaptain && window.focusCaptain(${JSON.stringify(id)}); true;`,
    );
  }

  async function openAssign(pin: CaptainMapPin) {
    setAssignFor(pin);
    setAssignError("");
    setOrders([]);
    const response = await apiFetch(
      sessionRef.current,
      "/orders?status=AVAILABLE&pageSize=50",
      { method: "GET", headers: { "cache-control": "no-store" } },
      onSession,
    );
    if (!response?.ok) {
      setAssignError("تعذر تحميل الطلبات المتاحة");
      return;
    }
    const body: unknown = await response.json();
    const rows =
      body &&
      typeof body === "object" &&
      "orders" in body &&
      Array.isArray(body.orders)
        ? (body.orders as OrderListItem[])
        : [];
    setOrders(rows.filter((order) => order.status === "AVAILABLE"));
  }

  async function assign(orderId: string) {
    if (!assignFor) {
      return;
    }
    setAssignPending(true);
    setAssignError("");
    const response = await apiFetch(
      sessionRef.current,
      `/orders/${orderId}/assign`,
      {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ captainId: assignFor.id }),
      },
      onSession,
    );
    setAssignPending(false);
    if (!response?.ok) {
      const body: unknown = await response?.json().catch(() => null);
      const message =
        body &&
        typeof body === "object" &&
        "error" in body &&
        body.error &&
        typeof body.error === "object" &&
        "message" in body.error &&
        typeof body.error.message === "string"
          ? body.error.message
          : "تعذر إسناد الطلب";
      setAssignError(message);
      return;
    }
    setOrders((current) => current.filter((order) => order.id !== orderId));
    setAssignFor(null);
  }

  return (
    <View style={styles.page}>
      <Text style={styles.title}>توزع السائقين</Text>
      <View style={styles.board}>
        <View style={styles.side}>
          <Text style={styles.sideTitle}>النشطون</Text>
          {error ? <Text style={styles.error}>{error}</Text> : null}
          <ScrollView contentContainerStyle={styles.sideList}>
            {active.length === 0 ? (
              <Text style={styles.hint}>لا يوجد سائق نشط الآن.</Text>
            ) : (
              active.map((pin) => (
                <Pressable
                  key={pin.id}
                  style={[
                    styles.driver,
                    pin.id === focusId ? styles.driverOn : null,
                  ]}
                  onPress={() => focusCaptain(pin.id)}
                >
                  <View
                    style={[
                      styles.dot,
                      {
                        backgroundColor:
                          pin.activeOrderCount > 0 ? "#C2410C" : "#15803D",
                      },
                    ]}
                  />
                  <Text style={styles.driverName} numberOfLines={1}>
                    {pin.displayName}
                  </Text>
                </Pressable>
              ))
            )}
          </ScrollView>
        </View>
        <WebView
          ref={webRef}
          style={styles.map}
          originWhitelist={["*"]}
          source={{ html: MAP_HTML }}
          onLoadEnd={() => setReady(true)}
          onMessage={(event) => {
            let body: unknown;
            try {
              body = JSON.parse(event.nativeEvent.data);
            } catch {
              return;
            }
            if (!body || typeof body !== "object" || !("type" in body)) {
              return;
            }
            const id = "id" in body && typeof body.id === "string" ? body.id : "";
            if (body.type === "select") {
              setFocusId(id);
            }
            if (body.type === "assign") {
              const pin = pins.find((item) => item.id === id) ?? focused;
              if (pin) {
                void openAssign(pin);
              }
            }
          }}
          javaScriptEnabled
          domStorageEnabled
        />
      </View>
      <Modal
        visible={assignFor !== null}
        transparent
        animationType="fade"
        onRequestClose={() => setAssignFor(null)}
      >
        <RtlHost style={styles.assignScrim}>
          <View style={styles.assignCard}>
            <Text style={styles.sideTitle}>
              إسناد طلب إلى {assignFor?.displayName}
            </Text>
            <ScrollView style={styles.assignList}>
              {orders.length === 0 ? (
                <Text style={styles.hint}>لا توجد طلبات متاحة.</Text>
              ) : (
                orders.map((order) => (
                  <Pressable
                    key={order.id}
                    style={styles.orderRow}
                    disabled={assignPending}
                    onPress={() => void assign(order.id)}
                  >
                    <Text style={styles.driverName}>{order.code}</Text>
                    <Text style={styles.hint} numberOfLines={1}>
                      {order.customerName?.trim() || "بدون اسم"} ·{" "}
                      {order.purchaseSummary.trim() || "بدون مشتريات"}
                    </Text>
                  </Pressable>
                ))
              )}
            </ScrollView>
            {assignError ? <Text style={styles.error}>{assignError}</Text> : null}
            <Pressable onPress={() => setAssignFor(null)}>
              <Text style={styles.hint}>إغلاق</Text>
            </Pressable>
          </View>
        </RtlHost>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, paddingHorizontal: 12, paddingTop: 8, gap: 8 },
  board: { flex: 1, flexDirection: "row", gap: 8 },
  side: {
    width: 118,
    borderWidth: 1,
    borderColor: theme.border,
    borderRadius: 14,
    backgroundColor: theme.surface,
    padding: 8,
    gap: 6,
  },
  sideTitle: {
    color: theme.text,
    fontSize: 14,
    fontWeight: "800",
    writingDirection: "rtl",
    textAlign: "right",
  },
  sideList: { gap: 6, paddingBottom: 8 },
  driver: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingVertical: 8,
    paddingHorizontal: 6,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: theme.border,
  },
  driverOn: { borderColor: theme.primary, backgroundColor: "#FFF7ED" },
  driverName: {
    flex: 1,
    color: theme.text,
    fontSize: 12,
    fontWeight: "700",
    writingDirection: "rtl",
    textAlign: "right",
  },
  dot: { width: 8, height: 8, borderRadius: 4 },
  assignScrim: {
    flex: 1,
    backgroundColor: "rgba(23,23,23,0.4)",
    justifyContent: "center",
    padding: 20,
  },
  assignCard: {
    maxHeight: "70%",
    backgroundColor: theme.surface,
    borderRadius: 16,
    padding: 16,
    gap: 10,
  },
  assignList: { maxHeight: 280 },
  orderRow: {
    paddingVertical: 10,
    borderBottomWidth: 1,
    borderBottomColor: theme.border,
  },
  title: {
    color: theme.text,
    fontSize: 20,
    fontWeight: "800",
    writingDirection: "rtl",
    textAlign: "right",
  },
  hint: {
    color: theme.muted,
    fontSize: 12,
    writingDirection: "rtl",
    textAlign: "right",
  },
  count: {
    color: theme.text,
    fontSize: 13,
    fontWeight: "700",
    writingDirection: "rtl",
    textAlign: "right",
  },
  error: {
    color: theme.dangerFg,
    fontWeight: "700",
    writingDirection: "rtl",
    textAlign: "right",
  },
  map: { flex: 1, borderRadius: 16, overflow: "hidden" },
});
