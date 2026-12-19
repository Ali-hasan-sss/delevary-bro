import { useEffect, useMemo, useRef, useState } from "react";
import { Modal, Pressable, ScrollView, View } from "react-native";
import { WebView } from "react-native-webview";
import { io } from "socket.io-client";
import type { CaptainMapPin, OrderListItem } from "@delivery/shared";
import { apiFetch } from "./api";
import { captainMapDocument } from "./captain-map-document";
import { apiUrl, appVersion, type Session } from "./session";
import { RtlHost } from "./rtl";
import { createStyles, useTheme } from "./theme";
import { Text, TextInput } from "./typography";

const FRESH_MS = 90_000;

function freshPins(pins: CaptainMapPin[]): CaptainMapPin[] {
  const now = Date.now();
  return pins.filter((pin) => {
    const at = Date.parse(pin.at);
    return Number.isFinite(at) && now - at <= FRESH_MS;
  });
}

export function CaptainMapPage({
  session,
  onSession,
}: {
  session: Session;
  onSession: (session: Session) => void;
}) {
  const theme = useTheme();
  const styles = useStyles();
  const webRef = useRef<WebView>(null);
  const [pins, setPins] = useState<CaptainMapPin[]>([]);
  const [ready, setReady] = useState(false);
  const [error, setError] = useState("");
  const [focusId, setFocusId] = useState<string | null>(null);
  const [assignFor, setAssignFor] = useState<CaptainMapPin | null>(null);
  const [orders, setOrders] = useState<OrderListItem[]>([]);
  const [assignError, setAssignError] = useState("");
  const [assignPending, setAssignPending] = useState(false);
  const [query, setQuery] = useState("");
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
      auth: { token: session.accessToken, appVersion: appVersion() },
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
  const needle = query.trim().toLowerCase();
  const matches = useMemo(() => {
    if (!needle) {
      return [];
    }
    const digits = needle.replace(/\s/g, "");
    return pins.filter((pin) => {
      const name = pin.displayName.trim().toLowerCase();
      const phone = (pin.phone ?? "").replace(/\s/g, "");
      return name.includes(needle) || (digits.length > 0 && phone.includes(digits));
    });
  }, [needle, pins]);
  const matchId = matches[0]?.id ?? null;

  useEffect(() => {
    if (!ready || !needle || !matchId) {
      return;
    }
    setFocusId(matchId);
    webRef.current?.injectJavaScript(
      `window.focusCaptain && window.focusCaptain(${JSON.stringify(matchId)}); true;`,
    );
  }, [matchId, needle, ready]);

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
      <Text style={styles.title}>توزع الكباتن</Text>
      <View style={styles.searchWrap}>
        <TextInput
          style={styles.search}
          value={query}
          onChangeText={setQuery}
          placeholder="ابحث عن سائق بالاسم أو الهاتف"
          placeholderTextColor={theme.muted}
          accessibilityLabel="بحث عن سائق"
          returnKeyType="search"
        />
        {needle ? (
          <View style={styles.results}>
            {matches.length === 0 ? (
              <Text style={styles.emptyResult}>لا يوجد سائق بهذا الاسم.</Text>
            ) : (
              matches.slice(0, 5).map((pin) => (
                <Pressable
                  key={pin.id}
                  style={[
                    styles.result,
                    pin.id === focusId ? styles.driverOn : null,
                  ]}
                  onPress={() => focusCaptain(pin.id)}
                >
                  <Text style={styles.driverName} numberOfLines={1}>
                    {pin.displayName}
                  </Text>
                  {pin.phone ? (
                    <Text style={styles.phone}>{pin.phone}</Text>
                  ) : null}
                </Pressable>
              ))
            )}
          </View>
        ) : null}
      </View>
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
                          pin.activeOrderCount > 0
                            ? theme.primaryButton
                            : theme.okFg,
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
          key={theme.mode}
          ref={webRef}
          style={styles.map}
          originWhitelist={["*"]}
          source={{
            html: captainMapDocument(
              `${apiUrl()}/maps/tiles/{z}/{x}/{y}`,
              theme.mode === "dark",
            ),
            baseUrl: apiUrl(),
          }}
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

const useStyles = createStyles((theme) => ({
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
  driverOn: { borderColor: theme.primary, backgroundColor: theme.warmBg },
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
  searchWrap: { zIndex: 2 },
  search: {
    height: 52,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: theme.border,
    backgroundColor: theme.surface,
    paddingHorizontal: 12,
    color: theme.text,
    writingDirection: "rtl",
    textAlign: "right",
  },
  results: {
    position: "absolute",
    top: 56,
    left: 0,
    right: 0,
    borderWidth: 1,
    borderColor: theme.border,
    borderRadius: 12,
    backgroundColor: theme.surface,
    overflow: "hidden",
    elevation: 4,
  },
  result: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    paddingVertical: 10,
    paddingHorizontal: 12,
    borderBottomWidth: 1,
    borderBottomColor: theme.border,
  },
  emptyResult: {
    color: theme.muted,
    fontSize: 12,
    writingDirection: "rtl",
    textAlign: "right",
    paddingVertical: 10,
    paddingHorizontal: 12,
  },
  phone: {
    color: theme.muted,
    fontSize: 12,
    writingDirection: "ltr",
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
}));
