"use client";

import { useEffect, useRef } from "react";
import type { CircleMarker, LeafletMouseEvent, Map as LeafletMap } from "leaflet";
import "leaflet/dist/leaflet.css";

type LeafletApi = typeof import("leaflet");

const DAMASCUS = { latitude: 33.5138, longitude: 36.2765 };

function leafletOf(loaded: LeafletApi): LeafletApi {
  const candidate = loaded as LeafletApi & { default?: LeafletApi };
  return typeof candidate.map === "function"
    ? candidate
    : (candidate.default ?? candidate);
}

export function OrderMap({
  point,
  onChange,
}: {
  point: { latitude: number; longitude: number } | null;
  onChange: (point: { latitude: number; longitude: number }) => void;
}) {
  const host = useRef<HTMLDivElement>(null);
  const mapRef = useRef<LeafletMap | null>(null);
  const markerRef = useRef<CircleMarker | null>(null);
  const leafletRef = useRef<LeafletApi | null>(null);
  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;

  useEffect(() => {
    let cancelled = false;
    void import("leaflet").then((loaded) => {
      const leaflet = leafletOf(loaded);
      if (cancelled || !host.current || mapRef.current) {
        return;
      }
      leafletRef.current = leaflet;
      const start = point ?? DAMASCUS;
      const map = leaflet
        .map(host.current, { scrollWheelZoom: false })
        .setView([start.latitude, start.longitude], point ? 15 : 12);
      leaflet
        .tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
          attribution: "&copy; OpenStreetMap",
        })
        .addTo(map);
      map.on("click", (event: LeafletMouseEvent) => {
        onChangeRef.current({
          latitude: event.latlng.lat,
          longitude: event.latlng.lng,
        });
      });
      mapRef.current = map;
      if (point) {
        markerRef.current = leaflet
          .circleMarker([point.latitude, point.longitude], {
            radius: 8,
            color: "#C2410C",
            fillColor: "#C2410C",
            fillOpacity: 1,
          })
          .addTo(map);
      }
    });
    return () => {
      cancelled = true;
      mapRef.current?.remove();
      mapRef.current = null;
      markerRef.current = null;
      leafletRef.current = null;
    };
    // Mount once; point updates handled below.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const map = mapRef.current;
    const leaflet = leafletRef.current;
    if (!map || !leaflet) {
      return;
    }
    markerRef.current?.remove();
    markerRef.current = null;
    if (!point) {
      return;
    }
    markerRef.current = leaflet
      .circleMarker([point.latitude, point.longitude], {
        radius: 8,
        color: "#C2410C",
        fillColor: "#C2410C",
        fillOpacity: 1,
      })
      .addTo(map);
    map.setView([point.latitude, point.longitude], Math.max(map.getZoom(), 14));
  }, [point]);

  return <div ref={host} className="order-map" />;
}
