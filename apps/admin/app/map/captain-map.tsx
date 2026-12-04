"use client";

import type { CaptainMapPin, OrderListItem } from "@delivery/shared";
import type { LayerGroup, Map as LeafletMap, Marker } from "leaflet";
import { io, type Socket } from "socket.io-client";
import { useEffect, useRef, useState } from "react";
import "leaflet/dist/leaflet.css";

type LeafletApi = typeof import("leaflet");

const DAMASCUS = { latitude: 33.5138, longitude: 36.2765 };
const FRESH_MS = 90_000;

function freshPins(pins: CaptainMapPin[]): CaptainMapPin[] {
  const now = Date.now();
  return pins.filter((pin) => {
    const at = Date.parse(pin.at);
    return Number.isFinite(at) && now - at <= FRESH_MS;
  });
}

function colorOf(pin: CaptainMapPin): string {
  if (pin.activeOrderCount > 0) {
    return "#C2410C";
  }
  return pin.availability === "AVAILABLE" ? "#15803D" : "#64748B";
}

function leafletOf(loaded: LeafletApi): LeafletApi {
  const candidate = loaded as LeafletApi & { default?: LeafletApi };
  return typeof candidate.map === "function"
    ? candidate
    : (candidate.default ?? candidate);
}

function escapeHtml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

export function CaptainMapBoard({ socketUrl }: { socketUrl: string }) {
  const host = useRef<HTMLDivElement>(null);
  const mapRef = useRef<LeafletMap | null>(null);
  const layerRef = useRef<LayerGroup | null>(null);
  const leafletRef = useRef<LeafletApi | null>(null);
  const fitted = useRef(false);
  const [pins, setPins] = useState<CaptainMapPin[]>([]);
  const [error, setError] = useState("");
  const [ready, setReady] = useState(false);
  const [focusId, setFocusId] = useState<string | null>(null);
  const [spot, setSpot] = useState<{ x: number; y: number } | null>(null);
  const [assignOpen, setAssignOpen] = useState(false);
  const [orders, setOrders] = useState<OrderListItem[]>([]);
  const [assignError, setAssignError] = useState("");
  const [assignPending, setAssignPending] = useState(false);
  const chooseRef = useRef<(id: string) => void>(() => {});

  useEffect(() => {
    let cancelled = false;
    async function load() {
      const response = await fetch("/api/captains/locations", {
        cache: "no-store",
        headers: { "cache-control": "no-store" },
      });
      const body: unknown = await response.json().catch(() => null);
      if (cancelled) {
        return;
      }
      if (!response.ok) {
        const message =
          body &&
          typeof body === "object" &&
          "error" in body &&
          body.error &&
          typeof body.error === "object" &&
          "message" in body.error &&
          typeof body.error.message === "string"
            ? body.error.message
            : "تعذر تحميل مواقع الكباتن";
        setError(message);
        return;
      }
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
    const timer = window.setInterval(() => {
      void load();
    }, 60_000);
    let socket: Socket | null = null;
    let closed = false;
    socket = io(socketUrl, {
      reconnection: true,
      auth: (done) => {
        void fetch("/api/session/access")
          .then((response) => (response.ok ? response.json() : null))
          .then((body: unknown) => {
            if (closed) {
              return;
            }
            const token =
              body &&
              typeof body === "object" &&
              "accessToken" in body &&
              typeof body.accessToken === "string"
                ? body.accessToken
                : "";
            done({ token });
          })
          .catch(() => {
            if (!closed) {
              done({ token: "" });
            }
          });
      },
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
      cancelled = true;
      closed = true;
      window.clearInterval(timer);
      socket?.close();
    };
  }, [socketUrl]);

  useEffect(() => {
    let cancelled = false;
    void import("leaflet").then((loaded) => {
      const leaflet = leafletOf(loaded);
      if (cancelled || !host.current || mapRef.current) {
        return;
      }
      leafletRef.current = leaflet;
      const map = leaflet.map(host.current).setView(
        [DAMASCUS.latitude, DAMASCUS.longitude],
        12,
      );
      leaflet
        .tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
          attribution: "&copy; OpenStreetMap",
        })
        .addTo(map);
      layerRef.current = leaflet.layerGroup().addTo(map);
      mapRef.current = map;
      setReady(true);
    });
    return () => {
      cancelled = true;
      mapRef.current?.remove();
      mapRef.current = null;
      layerRef.current = null;
      leafletRef.current = null;
      setReady(false);
    };
  }, []);

  useEffect(() => {
    const leaflet = leafletRef.current;
    const layer = layerRef.current;
    const map = mapRef.current;
    if (!ready || !leaflet || !layer || !map) {
      return;
    }
    layer.clearLayers();
    const points: Array<[number, number]> = [];
    for (const pin of pins) {
      const name = pin.displayName.trim() || "كابتن";
      const width = Math.max(84, Math.min(220, name.length * 13 + 28));
      const height = 36;
      const marker: Marker = leaflet.marker([pin.latitude, pin.longitude], {
        icon: leaflet.divIcon({
          className: "captain-pin-wrap",
          html: `<div class="captain-pin" style="background:${colorOf(pin)}">${escapeHtml(name)}</div>`,
          iconSize: [width, height],
          iconAnchor: [width / 2, height / 2],
        }),
        keyboard: false,
      });
      marker.on("click", () => chooseRef.current(pin.id));
      marker.addTo(layer);
      points.push([pin.latitude, pin.longitude]);
    }
    if (!fitted.current && points.length > 0) {
      fitted.current = true;
      if (points.length === 1) {
        map.setView(points[0]!, 16);
      } else {
        map.fitBounds(points, { padding: [28, 28] });
      }
    }
  }, [pins, ready]);

  const active = pins.filter((pin) => pin.availability === "AVAILABLE");
  const focused = pins.find((pin) => pin.id === focusId) ?? null;

  function choose(id: string) {
    setFocusId(id);
    setAssignOpen(false);
    setAssignError("");
    const pin = pins.find((item) => item.id === id);
    if (pin && mapRef.current) {
      mapRef.current.flyTo([pin.latitude, pin.longitude], 16, { duration: 0.45 });
    }
  }
  chooseRef.current = choose;

  useEffect(() => {
    const map = mapRef.current;
    if (!map || !ready) {
      return;
    }
    function place() {
      const pin = pins.find((item) => item.id === focusId);
      if (!pin || !map) {
        setSpot(null);
        return;
      }
      const point = map.latLngToContainerPoint([pin.latitude, pin.longitude]);
      setSpot({ x: point.x, y: point.y });
    }
    place();
    map.on("move zoom", place);
    return () => {
      map.off("move zoom", place);
    };
  }, [focusId, pins, ready]);

  async function openAssign() {
    setAssignOpen(true);
    setAssignError("");
    const response = await fetch("/api/orders?status=AVAILABLE&pageSize=50", {
      cache: "no-store",
    });
    const body: unknown = await response.json().catch(() => null);
    const rows =
      body &&
      typeof body === "object" &&
      "orders" in body &&
      Array.isArray(body.orders)
        ? (body.orders as OrderListItem[])
        : [];
    if (!response.ok) {
      setAssignError("تعذر تحميل الطلبات المتاحة");
      setOrders([]);
      return;
    }
    setOrders(rows.filter((order) => order.status === "AVAILABLE"));
  }

  async function assign(orderId: string) {
    if (!focused) {
      return;
    }
    setAssignPending(true);
    setAssignError("");
    const response = await fetch(`/api/orders/${orderId}/assign`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ captainId: focused.id }),
    });
    setAssignPending(false);
    if (!response.ok) {
      const body: unknown = await response.json().catch(() => null);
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
    setAssignOpen(false);
    setOrders((current) => current.filter((order) => order.id !== orderId));
  }

  return (
    <section className="fleet-board">
      <aside className="fleet-side">
        <h2>السائقون النشطون</h2>
        <p className="meta">
          الأخضر متاح، البرتقالي لديه طلب، والرمادي غير متاح. آخر دقيقة فقط.
        </p>
        {error ? (
          <p className="field-error" role="alert">
            {error}
          </p>
        ) : null}
        {active.length === 0 ? (
          <p className="meta">لا يوجد سائق نشط على الخريطة الآن.</p>
        ) : (
          <ul className="fleet-list">
            {active.map((pin) => (
              <li key={pin.id}>
                <button
                  className={pin.id === focusId ? "fleet-driver is-on" : "fleet-driver"}
                  type="button"
                  onClick={() => choose(pin.id)}
                >
                  <span className="fleet-dot" style={{ background: colorOf(pin) }} />
                  <span>
                    <strong>{pin.displayName}</strong>
                    <span className="meta">
                      {pin.activeOrderCount} طلبات جارية · {ago(pin.at)}
                    </span>
                  </span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </aside>
      <div className="fleet-stage">
        <div ref={host} className="fleet-map" />
        {focused && spot ? (
          <div
            className="fleet-card"
            style={{ left: spot.x, top: spot.y }}
          >
            <p className="fleet-card-name">{focused.displayName}</p>
            <p className="meta">
              {stateOf(focused)}
              {focused.phone ? ` · ${focused.phone}` : ""}
            </p>
            <p className="meta">
              طلبات جارية {focused.activeOrderCount} · {ago(focused.at)}
            </p>
            <button className="button-primary" type="button" onClick={() => void openAssign()}>
              إسناد طلب
            </button>
            {assignOpen ? (
              <div className="fleet-orders">
                {orders.length === 0 ? (
                  <p className="meta">لا توجد طلبات متاحة للإسناد.</p>
                ) : (
                  orders.map((order) => (
                    <button
                      key={order.id}
                      className="fleet-order"
                      type="button"
                      disabled={assignPending}
                      onClick={() => void assign(order.id)}
                    >
                      <strong>{order.code}</strong>
                      <span>
                        {order.customerName?.trim() || "بدون اسم"} ·{" "}
                        {order.purchaseSummary.trim() || "بدون مشتريات"}
                      </span>
                    </button>
                  ))
                )}
                {assignError ? (
                  <p className="field-error" role="alert">
                    {assignError}
                  </p>
                ) : null}
              </div>
            ) : null}
          </div>
        ) : null}
      </div>
    </section>
  );
}

function stateOf(pin: CaptainMapPin): string {
  if (pin.activeOrderCount > 0) {
    return "لديه طلب جارٍ";
  }
  return pin.availability === "AVAILABLE" ? "متاح" : "غير متاح";
}

function ago(iso: string): string {
  const at = Date.parse(iso);
  if (!Number.isFinite(at)) {
    return "";
  }
  const minutes = Math.max(0, Math.round((Date.now() - at) / 60_000));
  if (minutes < 1) {
    return "الآن";
  }
  return `قبل ${minutes} د`;
}