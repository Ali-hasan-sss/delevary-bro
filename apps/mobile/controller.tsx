import {
  ORDER_KINDS,
  ORDER_KIND_LABELS,
  ORDER_STATUS_LABELS,
  ORDER_STATUSES,
  deliveryFeeFromStops,
  waitingCharge,
  parsePurchaseLines,
  type CustomerDetail,
  type CustomerSearchHit,
  type OrderDetail,
  type OrderKind,
  type OrderListItem,
  type OrderStatus,
} from "@delivery/shared";
import { Ionicons } from "@expo/vector-icons";
import {
  forwardRef,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
  type Ref,
} from "react";
import {
  Dimensions,
  Keyboard,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  View,
  type KeyboardEvent,
  type LayoutChangeEvent,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { io } from "socket.io-client";
import { playInvoiceAlert } from "./alerts";
import { apiFetch } from "./api";
import { AppChrome, useChromeNav } from "./chrome";
import {
  InvoiceShareHost,
  sendInvoiceViaWhatsApp,
} from "./invoice-share";
import { ButtonSpinner, ScreenPlaceholder } from "./loading";
import { RtlHost } from "./rtl";
import { apiUrl, appVersion, type Session } from "./session";
import { createStyles, useTheme } from "./theme";
import { Text, TextInput, type TextInputRef } from "./typography";

type ControllerTab = "home" | "orders";

type StatusCounts = Record<OrderStatus, number>;

type DeliveryRates = {
  orderBaseFee: string;
  stopFee: string;
  waitBlockFee: string;
};

const EMPTY_COUNTS = Object.fromEntries(
  ORDER_STATUSES.map((status) => [status, 0]),
) as StatusCounts;

function emptyCounts(): StatusCounts {
  return { ...EMPTY_COUNTS };
}

function useControllerLive(session: Session, onPulse: () => void) {
  const onPulseRef = useRef(onPulse);
  onPulseRef.current = onPulse;
  useEffect(() => {
    const socket = io(apiUrl(), {
      auth: { token: session.accessToken, appVersion: appVersion() },
      reconnection: true,
    });
    const bump = () => onPulseRef.current();
    socket.on("connect", bump);
    socket.on("order.status.changed", bump);
    socket.on("order.assigned", bump);
    socket.on("order.released", bump);
    socket.on("order.updated", bump);
    socket.on("order.priced", bump);
    socket.on("order.available.upserted", bump);
    socket.on("order.available.removed", bump);
    return () => {
      socket.close();
    };
  }, [session.accessToken]);
}

export function ControllerShell({
  session,
  onLogout,
  onSession,
}: {
  session: Session;
  onLogout: () => void;
  onSession: (session: Session) => void;
}) {
  const [tab, setTab] = useState<ControllerTab>("home");
  const [creating, setCreating] = useState(false);
  const [pulse, setPulse] = useState(0);
  const [needsInvoiceCount, setNeedsInvoiceCount] = useState(0);
  const prevNeedsInvoice = useRef<number | null>(null);

  useControllerLive(session, () => setPulse((value) => value + 1));

  useEffect(() => {
    if (
      prevNeedsInvoice.current !== null &&
      needsInvoiceCount > prevNeedsInvoice.current
    ) {
      playInvoiceAlert();
    }
    prevNeedsInvoice.current = needsInvoiceCount;
  }, [needsInvoiceCount]);

  useEffect(() => {
    let active = true;
    void apiFetch(
      session,
      "/orders?page=1&pageSize=1&mine=1",
      { method: "GET" },
      onSession,
    ).then(async (response) => {
      if (!active || !response?.ok) {
        return;
      }
      const body: unknown = await response.json().catch(() => null);
      if (!isOrdersBody(body) && !isCountsBody(body)) {
        return;
      }
      if ("needsInvoiceCount" in body && typeof body.needsInvoiceCount === "number") {
        setNeedsInvoiceCount(body.needsInvoiceCount);
      }
    });
    return () => {
      active = false;
    };
  }, [session, onSession, pulse, tab]);

  return (
    <AppChrome session={session} onLogout={onLogout} onSession={onSession}>
      <ControllerMain
        tab={tab}
        session={session}
        onSession={onSession}
        pulse={pulse}
        needsInvoiceCount={needsInvoiceCount}
        creating={creating}
        onNeedsInvoiceCount={setNeedsInvoiceCount}
        onHome={() => setTab("home")}
        onOrders={() => setTab("orders")}
        onCreate={() => setCreating(true)}
        onCloseCreate={() => setCreating(false)}
        onCreated={() => {
          setCreating(false);
          setPulse((value) => value + 1);
          setTab("orders");
        }}
      />
    </AppChrome>
  );
}

function ControllerMain({
  tab,
  session,
  onSession,
  pulse,
  needsInvoiceCount,
  creating,
  onNeedsInvoiceCount,
  onHome,
  onOrders,
  onCreate,
  onCloseCreate,
  onCreated,
}: {
  tab: ControllerTab;
  session: Session;
  onSession: (session: Session) => void;
  pulse: number;
  needsInvoiceCount: number;
  creating: boolean;
  onNeedsInvoiceCount: (count: number) => void;
  onHome: () => void;
  onOrders: () => void;
  onCreate: () => void;
  onCloseCreate: () => void;
  onCreated: () => void;
}) {
  const styles = useStyles();
  const { chromeScreen } = useChromeNav();
  const insets = useSafeAreaInsets();
  const showMain = chromeScreen === "main";
  const contentBottomPad =
    DOCK_BOTTOM + DOCK_HEIGHT + FAB_SIZE / 2 + 24 + Math.max(insets.bottom, 0);

  return (
    <View style={styles.screen}>
      <View
        style={[styles.controllerMainPane, showMain ? null : styles.chromeHidden]}
        pointerEvents={showMain ? "auto" : "none"}
        importantForAccessibility={showMain ? "auto" : "no-hide-descendants"}
      >
        <InvoiceShareHost />
        <ScrollView
          contentContainerStyle={[
            styles.content,
            { paddingBottom: contentBottomPad },
          ]}
          keyboardShouldPersistTaps="handled"
        >
          {tab === "home" ? (
            <ControllerHome
              session={session}
              onSession={onSession}
              pulse={pulse}
              onOpenOrders={onOrders}
              onNeedsInvoiceCount={onNeedsInvoiceCount}
            />
          ) : null}
          {tab === "orders" ? (
            <ControllerOrders
              session={session}
              onSession={onSession}
              pulse={pulse}
              onNeedsInvoiceCount={onNeedsInvoiceCount}
            />
          ) : null}
        </ScrollView>
      </View>

      <ControllerDock
        tab={tab}
        needsInvoiceCount={needsInvoiceCount}
        onHome={onHome}
        onOrders={onOrders}
        onCreate={onCreate}
      />

      <CreateOrderModal
        visible={creating}
        session={session}
        onSession={onSession}
        onClose={onCloseCreate}
        onDone={onCreated}
      />
    </View>
  );
}

function ControllerDock({
  tab,
  needsInvoiceCount,
  onHome,
  onOrders,
  onCreate,
}: {
  tab: ControllerTab;
  needsInvoiceCount: number;
  onHome: () => void;
  onOrders: () => void;
  onCreate: () => void;
}) {
  const theme = useTheme();
  const styles = useStyles();
  const { exitChromeScreen } = useChromeNav();
  const insets = useSafeAreaInsets();
  const dockBottom = Math.max(insets.bottom, 8) + DOCK_BOTTOM;
  return (
    <View
      style={[
        styles.dock,
        { height: dockBottom + DOCK_HEIGHT + FAB_SIZE / 2 },
      ]}
      pointerEvents="box-none"
    >
      <View style={[styles.dockBar, { bottom: dockBottom }]}>
        <DockTab
          label="الرئيسية"
          icon="home"
          active={tab === "home"}
          onPress={() => {
            exitChromeScreen();
            onHome();
          }}
        />
        <View style={styles.dockSpacer} />
        <DockTab
          label="الطلبات"
          icon="list"
          active={tab === "orders"}
          badge={needsInvoiceCount}
          onPress={() => {
            exitChromeScreen();
            onOrders();
          }}
        />
      </View>
      <Pressable
        style={({ pressed }) => [
          styles.fab,
          {
            bottom: dockBottom + DOCK_HEIGHT - FAB_SIZE / 2,
          },
          pressed ? styles.fabPressed : null,
        ]}
        onPress={onCreate}
        accessibilityRole="button"
        accessibilityLabel="إضافة طلب"
      >
        <Ionicons name="add" size={32} color={theme.onPrimary} />
      </Pressable>
    </View>
  );
}

function DockTab({
  label,
  icon,
  active,
  badge = 0,
  onPress,
}: {
  label: string;
  icon: "home" | "list";
  active: boolean;
  badge?: number;
  onPress: () => void;
}) {
  const theme = useTheme();
  const styles = useStyles();
  return (
    <Pressable
      style={({ pressed }) => [
        styles.dockTab,
        pressed ? styles.dockPressed : null,
      ]}
      onPress={onPress}
      accessibilityRole="tab"
      accessibilityState={{ selected: active }}
      accessibilityLabel={
        badge > 0 ? `${label}، ${badge} بحاجة فاتورة` : label
      }
    >
      <View style={styles.dockIconWrap}>
        <Ionicons
          name={icon}
          size={22}
          color={active ? theme.primary : theme.muted}
        />
        {badge > 0 ? (
          <View style={styles.dockBadge}>
            <Text style={styles.dockBadgeText}>
              {badge > 99 ? "99+" : String(badge)}
            </Text>
          </View>
        ) : null}
      </View>
      <Text
        style={[styles.dockLabel, active ? styles.dockLabelOn : null]}
        numberOfLines={1}
      >
        {label}
      </Text>
    </Pressable>
  );
}

function ControllerHome({
  session,
  onSession,
  pulse,
  onOpenOrders,
  onNeedsInvoiceCount,
}: {
  session: Session;
  onSession: (session: Session) => void;
  pulse: number;
  onOpenOrders: () => void;
  onNeedsInvoiceCount: (count: number) => void;
}) {
  const styles = useStyles();
  const [counts, setCounts] = useState<StatusCounts>(emptyCounts);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;
    setLoading(true);
    void apiFetch(
      session,
      "/orders?page=1&pageSize=1&mine=1",
      { method: "GET" },
      onSession,
    ).then(async (response) => {
      if (!active) {
        return;
      }
      if (!response) {
        setError("تعذر الاتصال بالخادم");
        setLoading(false);
        return;
      }
      const body: unknown = await response.json().catch(() => null);
      if (!response.ok || !isCountsBody(body)) {
        setError(messageOf(body));
        setLoading(false);
        return;
      }
      setCounts(body.counts);
      if (
        "needsInvoiceCount" in body &&
        typeof body.needsInvoiceCount === "number"
      ) {
        onNeedsInvoiceCount(body.needsInvoiceCount);
      }
      setError("");
      setLoading(false);
    });
    return () => {
      active = false;
    };
  }, [session, onSession, pulse, onNeedsInvoiceCount]);

  const activeInProgress =
    counts.ASSIGNED +
    counts.PICKING_UP +
    counts.PICKED_UP +
    counts.ON_THE_WAY;
  const totalOpen =
    counts.DRAFT + counts.AVAILABLE + activeInProgress + counts.DELIVERED;

  const cards: { key: string; label: string; value: number; tone: "warm" | "soft" | "ok" | "danger" }[] =
    [
      { key: "available", label: "متاح", value: counts.AVAILABLE, tone: "warm" },
      {
        key: "progress",
        label: "قيد التنفيذ",
        value: activeInProgress,
        tone: "soft",
      },
      {
        key: "delivered",
        label: "تم التسليم",
        value: counts.DELIVERED,
        tone: "ok",
      },
      {
        key: "completed",
        label: "مكتمل",
        value: counts.COMPLETED,
        tone: "ok",
      },
      { key: "draft", label: "مسودة", value: counts.DRAFT, tone: "soft" },
      {
        key: "cancelled",
        label: "ملغى",
        value: counts.CANCELLED,
        tone: "danger",
      },
    ];

  return (
    <View style={styles.section}>
      {error ? <Text style={styles.error}>{error}</Text> : null}
      {loading ? (
        <ScreenPlaceholder lines={5} label="جاري تحميل النظرة العامة…" />
      ) : (
        <>
          <Pressable
            style={styles.totalCard}
            onPress={onOpenOrders}
            accessibilityRole="button"
          >
            <Text style={styles.totalLabel}>الطلبات المفتوحة</Text>
            <Text style={styles.totalValue}>{totalOpen}</Text>
            <Text style={styles.totalHint}>اضغط لعرض الطلبات</Text>
          </Pressable>

          <View style={styles.statsGrid}>
            {cards.map((card) => (
              <View
                key={card.key}
                style={[styles.statCard, toneStyle(styles, card.tone)]}
              >
                <Text style={styles.statValue}>{card.value}</Text>
                <Text style={styles.statLabel}>{card.label}</Text>
              </View>
            ))}
          </View>
        </>
      )}

    </View>
  );
}

type OrdersBoardTab =
  | "pending"
  | "active"
  | "completed"
  | "needsInvoice";

function ControllerOrders({
  session,
  onSession,
  pulse,
  onNeedsInvoiceCount,
}: {
  session: Session;
  onSession: (session: Session) => void;
  pulse: number;
  onNeedsInvoiceCount: (count: number) => void;
}) {
  const theme = useTheme();
  const styles = useStyles();
  const [boardTab, setBoardTab] = useState<OrdersBoardTab>("needsInvoice");
  const [orders, setOrders] = useState<OrderListItem[]>([]);
  const [counts, setCounts] = useState<StatusCounts>(emptyCounts);
  const [needsInvoiceCount, setNeedsInvoiceCount] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [purchasesOrder, setPurchasesOrder] = useState<OrderListItem | null>(
    null,
  );
  const [editPurchasesOrder, setEditPurchasesOrder] =
    useState<OrderListItem | null>(null);
  const [cancelOrder, setCancelOrder] = useState<OrderListItem | null>(null);
  const [sendingId, setSendingId] = useState<string | null>(null);
  const [boardTick, setBoardTick] = useState(0);
  const canCancel = session.user.permissions.includes("orders.cancel");

  const listQuery = useMemo(() => {
    if (boardTab === "pending") {
      return "status=DRAFT,AVAILABLE";
    }
    if (boardTab === "active") {
      return "status=ASSIGNED,PICKING_UP,PICKED_UP,ON_THE_WAY";
    }
    if (boardTab === "completed") {
      return "status=DELIVERED,COMPLETED";
    }
    return "status=DELIVERED,COMPLETED&invoiceSent=0";
  }, [boardTab]);

  useEffect(() => {
    let active = true;
    setLoading(true);
    void apiFetch(
      session,
      `/orders?page=1&pageSize=50&mine=1&${listQuery}`,
      { method: "GET" },
      onSession,
    ).then(async (response) => {
      if (!active) {
        return;
      }
      if (!response) {
        setError("تعذر الاتصال بالخادم");
        setLoading(false);
        return;
      }
      const body: unknown = await response.json().catch(() => null);
      if (!response.ok || !isOrdersBody(body)) {
        setError(messageOf(body));
        setLoading(false);
        return;
      }
      setOrders(body.orders);
      setCounts(body.counts);
      const nextNeeds = body.needsInvoiceCount ?? 0;
      setNeedsInvoiceCount(nextNeeds);
      onNeedsInvoiceCount(nextNeeds);
      setError("");
      setLoading(false);
    });
    return () => {
      active = false;
    };
  }, [session, onSession, pulse, listQuery, onNeedsInvoiceCount, boardTick]);

  const pendingCount = counts.DRAFT + counts.AVAILABLE;
  const activeCount =
    counts.ASSIGNED +
    counts.PICKING_UP +
    counts.PICKED_UP +
    counts.ON_THE_WAY;
  const completedCount = counts.DELIVERED + counts.COMPLETED;

  async function markInvoiceSent(orderId: string) {
    const response = await apiFetch(
      session,
      `/orders/${orderId}/invoice-sent`,
      { method: "POST" },
      onSession,
    );
    if (!response?.ok) {
      return;
    }
    const body: unknown = await response.json().catch(() => null);
    if (!isDetailBody(body)) {
      return;
    }
    setOrders((current) =>
      current
        .map((order) =>
          order.id === orderId
            ? {
                ...order,
                invoiceSent: true,
                invoiceSentAt: body.order.invoiceSentAt,
              }
            : order,
        )
        .filter((order) =>
          boardTab === "needsInvoice" ? !order.invoiceSent : true,
        ),
    );
    setNeedsInvoiceCount((value) => {
      const next = Math.max(0, value - 1);
      onNeedsInvoiceCount(next);
      return next;
    });
  }

  async function sendInvoice(order: OrderListItem) {
    setSendingId(order.id);
    setError("");
    try {
      const response = await apiFetch(
        session,
        `/orders/${order.id}`,
        { method: "GET" },
        onSession,
      );
      if (!response) {
        throw new Error("تعذر الاتصال بالخادم");
      }
      const body: unknown = await response.json().catch(() => null);
      if (!response.ok || !isDetailBody(body)) {
        throw new Error(messageOf(body));
      }
      const detail = body.order;
      const items = detail.items.length > 0 ? detail.items : order.items;
      await sendInvoiceViaWhatsApp({
        code: detail.code,
        customerName: detail.customerName,
        customerPhone: detail.customerPhone,
        items: items.map((item) => ({
          description: item.description,
          lineAmount: item.lineAmount,
        })),
        purchasesTotal:
          detail.itemsSubtotal ??
          String(
            items.reduce((sum, item) => sum + Number(item.lineAmount || 0), 0),
          ),
        waitFee: detail.waitFee,
        waitMinutes: detail.waitMinutes,
        deliveryFee: detail.deliveryFee,
        customerTotal: detail.customerTotal,
      });
      await markInvoiceSent(order.id);
    } catch (shareError) {
      setError(
        shareError instanceof Error
          ? shareError.message
          : "تعذر إرسال الفاتورة",
      );
    } finally {
      setSendingId(null);
    }
  }

  return (
    <View style={styles.section}>
      <Text style={styles.screenTitle}>طلباتي</Text>
      <View style={styles.boardTabs}>
        {(
          [
            [
              {
                key: "needsInvoice",
                label: "بحاجة فاتورة",
                count: needsInvoiceCount,
              },
              { key: "pending", label: "المعلقة", count: pendingCount },
            ],
            [
              { key: "active", label: "النشطة", count: activeCount },
              { key: "completed", label: "المكتملة", count: completedCount },
            ],
          ] as const
        ).map((row) => (
          <View key={row[0].key} style={styles.boardTabRow}>
            {row.map((tab) => {
              const on = boardTab === tab.key;
              const showAlertDot =
                tab.key === "needsInvoice" && needsInvoiceCount > 0;
              return (
                <Pressable
                  key={tab.key}
                  style={[styles.boardTab, on ? styles.boardTabOn : null]}
                  onPress={() => setBoardTab(tab.key)}
                  accessibilityRole="tab"
                  accessibilityState={{ selected: on }}
                >
                  {showAlertDot ? <View style={styles.alertDot} /> : null}
                  <Text
                    style={[
                      styles.boardTabText,
                      on ? styles.boardTabTextOn : null,
                    ]}
                  >
                    {tab.label}
                  </Text>
                  <View
                    style={[styles.countPill, on ? styles.countPillOn : null]}
                  >
                    <Text
                      style={[
                        styles.countPillText,
                        on ? styles.countPillTextOn : null,
                      ]}
                    >
                      {tab.count}
                    </Text>
                  </View>
                </Pressable>
              );
            })}
          </View>
        ))}
      </View>
      {error ? <Text style={styles.error}>{error}</Text> : null}
      {loading ? (
        <ScreenPlaceholder lines={4} label="جاري تحميل الطلبات…" />
      ) : orders.length === 0 ? (
        <Text style={styles.empty}>لا توجد طلبات في هذا التبويب</Text>
      ) : (
        <View style={styles.list}>
          {orders.map((order) => (
            <View key={order.id} style={styles.orderCard}>
              <View style={styles.orderTop}>
                <Text style={styles.orderCode}>{order.code}</Text>
                <View style={styles.badge}>
                  <Text style={styles.badgeText}>
                    {ORDER_STATUS_LABELS[order.status]}
                  </Text>
                </View>
              </View>
              <Text style={styles.orderLine}>
                {order.customerName?.trim() || "بدون اسم"} ·{" "}
                {order.customerPhone}
              </Text>
              <Text style={styles.orderMeta}>
                الكابتن:{" "}
                {order.assignedCaptainName?.trim() || "بلا كابتن"}
              </Text>
              {order.deliveryFee ? (
                <Text style={styles.orderFee}>
                  أجرة التوصيل {order.deliveryFee} ل.س
                </Text>
              ) : null}
              {order.waitFee && order.waitFee !== "0" ? (
                <Text style={styles.orderFee}>
                  انتظار {order.waitFee} ل.س
                </Text>
              ) : null}
              {order.status === "DELIVERED" || order.status === "COMPLETED" ? (
                <Text
                  style={
                    order.invoiceSent
                      ? styles.invoiceSent
                      : styles.invoicePending
                  }
                >
                  {order.invoiceSent
                    ? "تم إرسال الفاتورة"
                    : "الفاتورة لم تُرسل بعد"}
                </Text>
              ) : null}
              <View style={styles.orderActions}>
                <Pressable
                  style={styles.actionButton}
                  onPress={() => setPurchasesOrder(order)}
                  accessibilityRole="button"
                >
                  <Ionicons name="cart-outline" size={16} color={theme.primary} />
                  <Text style={styles.actionText}>عرض المشتريات</Text>
                </Pressable>
                {order.status !== "CANCELLED" &&
                order.status !== "COMPLETED" &&
                order.status !== "DELIVERED" ? (
                  <Pressable
                    style={styles.actionButton}
                    onPress={() => setEditPurchasesOrder(order)}
                    accessibilityRole="button"
                  >
                    <Ionicons
                      name="create-outline"
                      size={16}
                      color={theme.primary}
                    />
                    <Text style={styles.actionText}>تعديل المشتريات</Text>
                  </Pressable>
                ) : null}
                {(order.status === "DELIVERED" ||
                  order.status === "COMPLETED") &&
                !order.invoiceSent ? (
                  <Pressable
                    style={styles.actionButton}
                    onPress={() => setPurchasesOrder(order)}
                    accessibilityRole="button"
                  >
                    <Ionicons
                      name="time-outline"
                      size={16}
                      color={theme.primary}
                    />
                    <Text style={styles.actionText}>فترة الانتظار</Text>
                  </Pressable>
                ) : null}
                {(order.status === "DELIVERED" ||
                  order.status === "COMPLETED") &&
                !order.invoiceSent ? (
                  <Pressable
                    style={[styles.actionButton, styles.actionPrimary]}
                    disabled={sendingId === order.id}
                    onPress={() => void sendInvoice(order)}
                    accessibilityRole="button"
                    accessibilityState={{
                      busy: sendingId === order.id,
                      disabled: sendingId === order.id,
                    }}
                  >
                    {sendingId === order.id ? (
                      <ButtonSpinner light />
                    ) : (
                      <>
                        <Ionicons
                          name="logo-whatsapp"
                          size={16}
                          color={theme.onPrimary}
                        />
                        <Text style={styles.actionPrimaryText}>
                          إرسال الفاتورة
                        </Text>
                      </>
                    )}
                  </Pressable>
                ) : null}
                {canCancel &&
                order.status !== "CANCELLED" &&
                order.status !== "COMPLETED" ? (
                  <Pressable
                    style={[styles.actionButton, styles.actionDanger]}
                    onPress={() => setCancelOrder(order)}
                    accessibilityRole="button"
                  >
                    <Ionicons
                      name="close-circle-outline"
                      size={16}
                      color={theme.dangerFg}
                    />
                    <Text style={styles.actionDangerText}>إلغاء الطلب</Text>
                  </Pressable>
                ) : null}
              </View>
            </View>
          ))}
        </View>
      )}
      {purchasesOrder ? (
        <PurchasesModal
          order={purchasesOrder}
          session={session}
          onSession={onSession}
          onClose={() => setPurchasesOrder(null)}
          onInvoiceSent={() => void markInvoiceSent(purchasesOrder.id)}
          onRevised={() => setBoardTick((value) => value + 1)}
        />
      ) : null}
      {editPurchasesOrder ? (
        <EditPurchasesModal
          order={editPurchasesOrder}
          session={session}
          onSession={onSession}
          onClose={() => setEditPurchasesOrder(null)}
          onDone={() => {
            setEditPurchasesOrder(null);
            setBoardTick((value) => value + 1);
          }}
        />
      ) : null}
      {cancelOrder ? (
        <CancelOrderModal
          order={cancelOrder}
          session={session}
          onSession={onSession}
          onClose={() => setCancelOrder(null)}
          onDone={(cancelled) => {
            setCancelOrder(null);
            setOrders((current) =>
              current.filter((order) => order.id !== cancelled.id),
            );
            setCounts((current) => ({
              ...current,
              [cancelled.status]: Math.max(0, current[cancelled.status] - 1),
              CANCELLED: current.CANCELLED + 1,
            }));
            if (
              (cancelled.status === "DELIVERED" ||
                cancelled.status === "COMPLETED") &&
              !cancelled.invoiceSent
            ) {
              setNeedsInvoiceCount((value) => {
                const next = Math.max(0, value - 1);
                onNeedsInvoiceCount(next);
                return next;
              });
            }
          }}
        />
      ) : null}
    </View>
  );
}

function CancelOrderModal({
  order,
  session,
  onSession,
  onClose,
  onDone,
}: {
  order: OrderListItem;
  session: Session;
  onSession: (session: Session) => void;
  onClose: () => void;
  onDone: (order: OrderListItem) => void;
}) {
  const theme = useTheme();
  const styles = useStyles();
  const [reason, setReason] = useState("");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");

  async function confirm() {
    const note = reason.trim();
    if (note.length < 1) {
      setError("اكتب سبب الإلغاء");
      return;
    }
    setPending(true);
    setError("");
    const response = await apiFetch(
      session,
      `/orders/${order.id}/cancel`,
      {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ reason: note }),
      },
      onSession,
    );
    setPending(false);
    if (!response) {
      setError("تعذر الاتصال بالخادم");
      return;
    }
    if (!response.ok) {
      const body: unknown = await response.json().catch(() => null);
      setError(messageOf(body));
      return;
    }
    onDone(order);
  }

  return (
    <Modal visible transparent animationType="fade" onRequestClose={onClose}>
      <RtlHost style={styles.confirmScrim}>
        <View style={styles.confirmCard}>
          <View style={styles.confirmIconWrap}>
            <Ionicons name="warning-outline" size={28} color={theme.dangerFg} />
          </View>
          <Text style={styles.confirmTitle}>تأكيد إلغاء الطلب</Text>
          <Text style={styles.confirmMessage}>
            سيتم إلغاء الطلب{" "}
            <Text style={styles.confirmCode}>{order.code}</Text>
            {" "}الحالة الحالية: {ORDER_STATUS_LABELS[order.status]}. لا يمكن
            التراجع عن هذا الإجراء.
          </Text>
          <Text style={styles.confirmLabel}>سبب الإلغاء</Text>
          <TextInput
            style={[styles.input, styles.confirmInput]}
            value={reason}
            onChangeText={(value) => {
              setReason(value);
              setError("");
            }}
            placeholder="مثال: الزبون اعتذر / خطأ في الطلب"
            placeholderTextColor={theme.muted}
            textAlign="right"
            multiline
            maxLength={240}
            editable={!pending}
          />
          {error ? <Text style={styles.error}>{error}</Text> : null}
          <View style={styles.confirmActions}>
            <Pressable
              style={[
                styles.confirmDanger,
                pending ? styles.submitBusy : null,
              ]}
              disabled={pending}
              onPress={() => void confirm()}
              accessibilityRole="button"
              accessibilityState={{ busy: pending, disabled: pending }}
            >
              {pending ? (
                <ButtonSpinner light />
              ) : (
                <Text style={styles.confirmDangerText}>تأكيد الإلغاء</Text>
              )}
            </Pressable>
            <Pressable
              style={styles.confirmQuiet}
              disabled={pending}
              onPress={onClose}
              accessibilityRole="button"
            >
              <Text style={styles.confirmQuietText}>تراجع</Text>
            </Pressable>
          </View>
        </View>
      </RtlHost>
    </Modal>
  );
}

function EditPurchasesModal({
  order,
  session,
  onSession,
  onClose,
  onDone,
}: {
  order: OrderListItem;
  session: Session;
  onSession: (session: Session) => void;
  onClose: () => void;
  onDone: () => void;
}) {
  const theme = useTheme();
  const styles = useStyles();
  const [purchasesText, setPurchasesText] = useState(() =>
    (order.items ?? [])
      .flatMap((item) => parsePurchaseLines(item.description))
      .join("\n"),
  );
  const [stopCount, setStopCount] = useState(String(order.stopCount));
  const [externalBaseFee, setExternalBaseFee] = useState(
    order.externalBaseFee ?? "",
  );
  const [waitMinutes, setWaitMinutes] = useState(
    order.waitMinutes > 0 ? String(order.waitMinutes) : "",
  );
  const [rates, setRates] = useState<DeliveryRates | null>(null);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let active = true;
    void Promise.all([
      apiFetch(session, "/settings", { method: "GET" }, onSession).then(
        async (response) => {
          if (!active || !response?.ok) {
            return;
          }
          const body: unknown = await response.json().catch(() => null);
          if (!isSettingsBody(body)) {
            return;
          }
          setRates({
            orderBaseFee: body.settings.orderBaseFee,
            stopFee: body.settings.stopFee,
            waitBlockFee: body.settings.waitBlockFee,
          });
        },
      ),
      apiFetch(session, `/orders/${order.id}`, { method: "GET" }, onSession).then(
        async (response) => {
          if (!active) {
            return;
          }
          const body: unknown = response?.ok
            ? await response.json().catch(() => null)
            : null;
          if (isDetailBody(body)) {
            setPurchasesText(
              body.order.items
                .flatMap((item) => parsePurchaseLines(item.description))
                .join("\n"),
            );
            setStopCount(String(body.order.stopCount));
            setExternalBaseFee(body.order.externalBaseFee ?? "");
            setWaitMinutes(
              body.order.waitMinutes > 0 ? String(body.order.waitMinutes) : "",
            );
          }
          setLoading(false);
        },
      ),
    ]);
    return () => {
      active = false;
    };
  }, [order.id, session, onSession]);

  const previewFee = useMemo(() => {
    if (!rates) {
      return null;
    }
    const stops = Number(stopCount);
    if (!Number.isInteger(stops) || stops < 1) {
      return null;
    }
    const base =
      order.kind === "INTERNAL" ? rates.orderBaseFee : externalBaseFee.trim();
    if (!base) {
      return null;
    }
    try {
      return deliveryFeeFromStops(base, stops, rates.stopFee);
    } catch {
      return null;
    }
  }, [order.kind, stopCount, externalBaseFee, rates]);

  const waitPreview = useMemo(() => {
    if (!rates || !waitMinutes.trim()) {
      return null;
    }
    const minutes = Number(waitMinutes);
    if (!Number.isInteger(minutes) || minutes < 0) {
      return null;
    }
    try {
      return waitingCharge(minutes, rates.waitBlockFee);
    } catch {
      return null;
    }
  }, [waitMinutes, rates]);

  async function submit() {
    const stops = Number(stopCount);
    if (
      !stopCount.trim() ||
      !Number.isInteger(stops) ||
      stops < 1 ||
      stops > 100
    ) {
      setError("أدخل عدد نقاط توقف من 1 إلى 100");
      return;
    }
    if (order.kind === "EXTERNAL" && !externalBaseFee.trim()) {
      setError("أدخل السعر الأساسي الخارجي");
      return;
    }
    const minutes = waitMinutes.trim() ? Number(waitMinutes) : 0;
    if (!Number.isInteger(minutes) || minutes < 0 || minutes > 1440) {
      setError("فترة الانتظار من 0 إلى 1440 دقيقة");
      return;
    }
    setPending(true);
    setError("");
    const response = await apiFetch(
      session,
      `/orders/${order.id}`,
      {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          purchases: purchasesText,
          stopCount: stops,
          waitMinutes: minutes,
          ...(order.kind === "EXTERNAL" ? { externalBaseFee } : {}),
        }),
      },
      onSession,
    );
    setPending(false);
    if (!response?.ok) {
      setError(messageOf(await response?.json().catch(() => null)));
      return;
    }
    onDone();
  }

  return (
    <Modal visible animationType="slide" onRequestClose={onClose}>
      <RtlHost style={styles.modalScreen}>
      <KeyboardAvoidingView
        style={styles.modalScreen}
        behavior={Platform.OS === "ios" ? "padding" : undefined}
      >
        <View style={styles.modalHeader}>
          <Text style={styles.modalTitle} numberOfLines={1}>
            تعديل مشتريات {order.code}
          </Text>
          <Pressable
            style={styles.modalCloseHit}
            onPress={onClose}
            accessibilityRole="button"
            accessibilityLabel="إغلاق"
            hitSlop={8}
          >
            <Ionicons name="close" size={24} color={theme.text} />
          </Pressable>
        </View>
        <ScrollView
          contentContainerStyle={styles.modalBody}
          keyboardShouldPersistTaps="handled"
        >
          {error ? <Text style={styles.error}>{error}</Text> : null}
          <Text style={styles.hint}>
            كل سطر = بند. تتغير الأجرة إذا زاد عدد نقاط التوقف أو نقص.
          </Text>
          <TextInput
            style={[styles.input, styles.textarea]}
            value={purchasesText}
            onChangeText={setPurchasesText}
            editable={!loading && !pending}
            multiline
            textAlignVertical="top"
            textAlign="right"
            placeholder={"حليب\nخبز"}
          />
          <Text style={styles.sectionLabel}>عدد نقاط التوقف</Text>
          <TextInput
            style={[styles.input, styles.ltrInput]}
            value={stopCount}
            onChangeText={setStopCount}
            editable={!loading && !pending}
            keyboardType="numeric"
            textAlign="left"
            placeholder="مثلاً 1"
            placeholderTextColor={theme.muted}
          />
          <Text style={styles.sectionLabel}>فترة الانتظار بالدقائق</Text>
          <TextInput
            style={[styles.input, styles.ltrInput]}
            value={waitMinutes}
            onChangeText={setWaitMinutes}
            editable={!loading && !pending}
            keyboardType="numeric"
            textAlign="left"
            placeholder="اختياري"
            placeholderTextColor={theme.muted}
          />
          <Text style={styles.hint}>
            أول 5 دقائق مجانية، ثم كل 5 دقائق بسعر{" "}
            {rates?.waitBlockFee ?? "—"} ل.س.
            {waitPreview
              ? ` المحتسب ${waitPreview.billedMinutes} د = ${waitPreview.fee} ل.س.`
              : ""}
          </Text>
          {order.kind === "EXTERNAL" ? (
            <>
              <Text style={styles.sectionLabel}>السعر الأساسي الخارجي</Text>
              <TextInput
                style={[styles.input, styles.ltrInput]}
                value={externalBaseFee}
                onChangeText={setExternalBaseFee}
                editable={!loading && !pending}
                keyboardType="numeric"
                textAlign="left"
                placeholderTextColor={theme.muted}
              />
            </>
          ) : null}
          <Text style={styles.hint}>
            الأجرة الحالية {order.deliveryFee ?? "—"} · المتوقعة{" "}
            {previewFee ?? "—"}
          </Text>
          <Pressable
            style={[styles.submit, pending ? styles.submitBusy : null]}
            disabled={pending || loading}
            onPress={() => void submit()}
            accessibilityRole="button"
          >
            {pending ? (
              <ButtonSpinner light />
            ) : (
              <Text style={styles.submitText}>حفظ المشتريات</Text>
            )}
          </Pressable>
        </ScrollView>
      </KeyboardAvoidingView>
      </RtlHost>
    </Modal>
  );
}

function PurchasesModal({
  order,
  session,
  onSession,
  onClose,
  onInvoiceSent,
  onRevised,
}: {
  order: OrderListItem;
  session: Session;
  onSession: (session: Session) => void;
  onClose: () => void;
  onInvoiceSent?: () => void;
  onRevised?: () => void;
}) {
  const theme = useTheme();
  const styles = useStyles();
  const [detail, setDetail] = useState<OrderDetail | null>(null);
  const [error, setError] = useState("");
  const [shareBusy, setShareBusy] = useState(false);
  const [shareNote, setShareNote] = useState("");
  const [invoiceMarked, setInvoiceMarked] = useState(false);
  const [waitMinutes, setWaitMinutes] = useState(
    order.waitMinutes > 0 ? String(order.waitMinutes) : "",
  );
  const [rates, setRates] = useState<DeliveryRates | null>(null);
  const [waitBusy, setWaitBusy] = useState(false);
  const invoiceSent =
    invoiceMarked || detail?.invoiceSent || order.invoiceSent;
  const deliveredOrCompleted =
    order.status === "DELIVERED" || order.status === "COMPLETED";
  const canSendInvoice = deliveredOrCompleted && !invoiceSent;

  useEffect(() => {
    let active = true;
    setInvoiceMarked(false);
    void Promise.all([
      apiFetch(session, "/settings", { method: "GET" }, onSession).then(
        async (response) => {
          if (!active || !response?.ok) {
            return;
          }
          const body: unknown = await response.json().catch(() => null);
          if (!isSettingsBody(body)) {
            return;
          }
          setRates({
            orderBaseFee: body.settings.orderBaseFee,
            stopFee: body.settings.stopFee,
            waitBlockFee: body.settings.waitBlockFee,
          });
        },
      ),
      apiFetch(
        session,
        `/orders/${order.id}`,
        { method: "GET" },
        onSession,
      ).then(async (response) => {
        if (!active) {
          return;
        }
        if (!response) {
          setError("تعذر الاتصال بالخادم");
          return;
        }
        const body: unknown = await response.json().catch(() => null);
        if (!response.ok || !isDetailBody(body)) {
          setError(messageOf(body));
          return;
        }
        setDetail(body.order);
        setWaitMinutes(
          body.order.waitMinutes > 0 ? String(body.order.waitMinutes) : "",
        );
      }),
    ]);
    return () => {
      active = false;
    };
  }, [order.id, session, onSession]);

  const waitPreview = useMemo(() => {
    if (!rates) {
      return null;
    }
    const minutes = waitMinutes.trim() ? Number(waitMinutes) : 0;
    if (!Number.isInteger(minutes) || minutes < 0 || minutes > 1440) {
      return null;
    }
    try {
      return waitingCharge(minutes, rates.waitBlockFee);
    } catch {
      return null;
    }
  }, [rates, waitMinutes]);

  const items = detail?.items ?? order.items ?? [];
  const deliveryFee = detail?.deliveryFee ?? order.deliveryFee;
  const customerTotal = detail?.customerTotal ?? order.customerTotal;
  const purchasesTotal =
    detail?.itemsSubtotal ??
    String(
      items.reduce((sum, item) => sum + Number(item.lineAmount || 0), 0),
    );

  async function saveWait(): Promise<OrderDetail | null> {
    const minutes = waitMinutes.trim() ? Number(waitMinutes) : 0;
    if (!Number.isInteger(minutes) || minutes < 0 || minutes > 1440) {
      setError("فترة الانتظار من 0 إلى 1440 دقيقة");
      return null;
    }
    if (detail && minutes === detail.waitMinutes) {
      return detail;
    }
    setWaitBusy(true);
    setError("");
    const response = await apiFetch(
      session,
      `/orders/${order.id}`,
      {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ waitMinutes: minutes }),
      },
      onSession,
    );
    const body: unknown = await response?.json().catch(() => null);
    setWaitBusy(false);
    if (!response?.ok || !isDetailBody(body)) {
      setError(messageOf(body));
      return null;
    }
    setDetail(body.order);
    onRevised?.();
    return body.order;
  }

  async function sendInvoice() {
    setShareNote("");
    const saved = await saveWait();
    if (!saved) {
      return;
    }
    const savedItems = saved.items;
    const savedPurchases =
      saved.itemsSubtotal ??
      String(
        savedItems.reduce((sum, item) => sum + Number(item.lineAmount || 0), 0),
      );
    setShareBusy(true);
    setError("");
    try {
      const note = await sendInvoiceViaWhatsApp({
        code: order.code,
        customerName: saved.customerName,
        customerPhone: saved.customerPhone,
        items: savedItems.map((item) => ({
          description: item.description,
          lineAmount: item.lineAmount,
        })),
        purchasesTotal: savedPurchases,
        waitFee: saved.waitFee,
        waitMinutes: saved.waitMinutes,
        deliveryFee: saved.deliveryFee,
        customerTotal: saved.customerTotal,
      });
      setShareNote(note);
      setInvoiceMarked(true);
      onInvoiceSent?.();
    } catch (shareError) {
      setError(
        shareError instanceof Error
          ? shareError.message
          : "تعذر إرسال الفاتورة",
      );
    } finally {
      setShareBusy(false);
    }
  }

  const shownWaitFee =
    canSendInvoice && waitPreview ? waitPreview.fee : detail?.waitFee;
  const shownBilledMinutes =
    canSendInvoice && waitPreview
      ? waitPreview.billedMinutes
      : detail && detail.waitMinutes > 5
        ? Math.floor((detail.waitMinutes - 5) / 5) * 5
        : 0;
  const shownTotal =
    canSendInvoice && waitPreview && detail?.customerTotal
      ? String(
          Number(detail.customerTotal) -
            Number(detail.waitFee || "0") +
            Number(waitPreview.fee),
        )
      : customerTotal;
  const typedMinutes = waitMinutes.trim() ? Number(waitMinutes) : 0;
  const waitDirty =
    !!detail &&
    Number.isInteger(typedMinutes) &&
    typedMinutes !== detail.waitMinutes;

  return (
    <Modal visible animationType="slide" onRequestClose={onClose}>
      <RtlHost style={styles.modalScreen}>
      <KeyboardAvoidingView
        style={styles.modalScreen}
        behavior={Platform.OS === "ios" ? "padding" : undefined}
      >
        <View style={styles.modalHeader}>
          <Text style={styles.modalTitle} numberOfLines={1}>
            مشتريات {order.code}
          </Text>
          <Pressable
            style={styles.modalCloseHit}
            onPress={onClose}
            accessibilityRole="button"
            accessibilityLabel="إغلاق"
            hitSlop={8}
          >
            <Ionicons name="close" size={24} color={theme.text} />
          </Pressable>
        </View>
        <ScrollView contentContainerStyle={styles.modalBody}>
          {error ? <Text style={styles.error}>{error}</Text> : null}
          <Text style={styles.sectionLabel}>المشتريات</Text>
          {items.length === 0 ? (
            <Text style={styles.empty}>لا توجد بنود</Text>
          ) : (
            <View style={styles.purchaseList}>
              {items.map((item) => (
                <View key={item.id} style={styles.purchaseItem}>
                  <Text style={styles.purchaseDesc}>{item.description}</Text>
                  <Text style={styles.purchaseAmount}>
                    {item.lineAmount} ل.س
                  </Text>
                </View>
              ))}
            </View>
          )}
          <View style={styles.invoiceBox}>
            <Text style={styles.sectionLabel}>الفاتورة</Text>
            <View style={styles.invoiceRow}>
              <Text style={styles.invoiceLabel}>مجموع المشتريات</Text>
              <Text style={styles.invoiceValue}>{purchasesTotal}</Text>
            </View>
            {shownWaitFee && shownWaitFee !== "0" ? (
              <View style={styles.invoiceRow}>
                <Text style={styles.invoiceLabel}>
                  انتظار
                  {shownBilledMinutes > 0 ? ` (${shownBilledMinutes} د)` : ""}
                </Text>
                <Text style={styles.invoiceValue}>{shownWaitFee}</Text>
              </View>
            ) : null}
            <View style={styles.invoiceRow}>
              <Text style={styles.invoiceLabel}>أجرة التوصيل</Text>
              <Text style={styles.invoiceValue}>{deliveryFee ?? "—"}</Text>
            </View>
            <View style={[styles.invoiceRow, styles.invoiceTotal]}>
              <Text style={styles.invoiceTotalLabel}>الإجمالي</Text>
              <Text style={styles.invoiceTotalValue}>
                {shownTotal ?? "—"} ل.س
              </Text>
            </View>
          </View>
          {canSendInvoice ? (
            <>
              <Text style={styles.sectionLabel}>فترة الانتظار بالدقائق</Text>
              <TextInput
                style={[styles.input, styles.ltrInput]}
                value={waitMinutes}
                onChangeText={setWaitMinutes}
                editable={!waitBusy && !shareBusy}
                keyboardType="numeric"
                textAlign="left"
                placeholder="اختياري"
                placeholderTextColor={theme.muted}
              />
              <Text style={styles.hint}>
                أول 5 دقائق مجانية، ثم كل 5 دقائق بسعر{" "}
                {rates?.waitBlockFee ?? "—"} ل.س.
                {waitPreview
                  ? ` المحتسب ${waitPreview.billedMinutes} د = ${waitPreview.fee} ل.س.`
                  : ""}
              </Text>
              {waitDirty ? (
                <Pressable
                  style={[styles.submit, waitBusy ? styles.submitBusy : null]}
                  disabled={waitBusy || shareBusy}
                  onPress={() => void saveWait()}
                  accessibilityRole="button"
                >
                  {waitBusy ? (
                    <ButtonSpinner light />
                  ) : (
                    <Text style={styles.submitText}>حفظ الانتظار</Text>
                  )}
                </Pressable>
              ) : null}
            </>
          ) : null}
          {shareNote ? <Text style={styles.hint}>{shareNote}</Text> : null}
          {canSendInvoice ? (
            <Pressable
              style={[
                styles.whatsappSubmit,
                shareBusy ? styles.submitBusy : null,
              ]}
              disabled={shareBusy || waitBusy || items.length === 0}
              onPress={() => void sendInvoice()}
              accessibilityRole="button"
              accessibilityState={{ busy: shareBusy, disabled: shareBusy }}
            >
              {shareBusy ? (
                <ButtonSpinner light />
              ) : (
                <>
                  <Ionicons
                    name="logo-whatsapp"
                    size={20}
                    color={theme.onPrimary}
                  />
                  <Text style={styles.submitText}>إرسال الفاتورة</Text>
                </>
              )}
            </Pressable>
          ) : deliveredOrCompleted && invoiceSent ? (
            <Text style={styles.invoiceSent}>تم إرسال الفاتورة</Text>
          ) : null}
        </ScrollView>
      </KeyboardAvoidingView>
      </RtlHost>
    </Modal>
  );
}

type CreateFieldKey =
  | "customerPhone"
  | "stopCount"
  | "externalBaseFee"
  | "purchases";

type FocusKey =
  | "customerPhone"
  | "customerName"
  | "addressLine"
  | "stopCount"
  | "externalBaseFee"
  | "purchases"
  | "purchasePlace"
  | "internalNotes";

const CREATE_FIELD_ORDER: CreateFieldKey[] = [
  "customerPhone",
  "stopCount",
  "externalBaseFee",
  "purchases",
];

function CreateOrderModal({
  visible,
  session,
  onSession,
  onClose,
  onDone,
}: {
  visible: boolean;
  session: Session;
  onSession: (session: Session) => void;
  onClose: () => void;
  onDone: () => void;
}) {
  const theme = useTheme();
  const styles = useStyles();
  const [customerName, setCustomerName] = useState("");
  const [customerPhone, setCustomerPhone] = useState("");
  const [customerId, setCustomerId] = useState<string | null>(null);
  const [customerAddressId, setCustomerAddressId] = useState<string | null>(
    null,
  );
  const [newAddressMode, setNewAddressMode] = useState(false);
  const [matchedCustomer, setMatchedCustomer] =
    useState<CustomerDetail | null>(null);
  const [phoneKnown, setPhoneKnown] = useState(false);
  const [phoneSuggestions, setPhoneSuggestions] = useState<
    CustomerSearchHit[]
  >([]);
  const [attachOpen, setAttachOpen] = useState(false);
  const [attachQuery, setAttachQuery] = useState("");
  const [attachHits, setAttachHits] = useState<CustomerSearchHit[]>([]);
  const [attachPending, setAttachPending] = useState(false);
  const [attachedHit, setAttachedHit] = useState<CustomerSearchHit | null>(
    null,
  );
  const [lookupPending, setLookupPending] = useState(false);
  const [purchases, setPurchases] = useState("");
  const [purchasePlace, setPurchasePlace] = useState("");
  const [addressLine, setAddressLine] = useState("");
  const [internalNotes, setInternalNotes] = useState("");
  const [kind, setKind] = useState<OrderKind>("INTERNAL");
  const [stopCount, setStopCount] = useState("");
  const [externalBaseFee, setExternalBaseFee] = useState("");
  const [rates, setRates] = useState<DeliveryRates | null>(null);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const [fieldErrors, setFieldErrors] = useState<
    Partial<Record<CreateFieldKey, string>>
  >({});
  const scrollRef = useRef<ScrollView>(null);
  const fieldOffset = useRef<Partial<Record<CreateFieldKey, number>>>({});
  const lookupTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const attachTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const scrollY = useRef(0);
  const keyboardTop = useRef(Dimensions.get("window").height);
  const windowBeforeKeyboard = useRef(Dimensions.get("window").height);
  const focusedField = useRef<View | null>(null);
  const inputRefs = useRef<Partial<Record<FocusKey, TextInputRef | null>>>({});
  const fieldNodes = useRef<Partial<Record<FocusKey, View | null>>>({});
  const [keyboardInset, setKeyboardInset] = useState(0);

  useEffect(() => {
    if (!visible) {
      return;
    }
    let active = true;
    void apiFetch(session, "/settings", { method: "GET" }, onSession).then(
      async (response) => {
        if (!active || !response?.ok) {
          return;
        }
        const body: unknown = await response.json().catch(() => null);
        if (!isSettingsBody(body)) {
          return;
        }
        setRates({
          orderBaseFee: body.settings.orderBaseFee,
          stopFee: body.settings.stopFee,
          waitBlockFee: body.settings.waitBlockFee,
        });
      },
    );
    return () => {
      active = false;
    };
  }, [visible, session, onSession]);

  useEffect(() => {
    if (!visible) {
      return;
    }
    if (lookupTimer.current) {
      clearTimeout(lookupTimer.current);
    }
    const digits = customerPhone.replace(/\D/g, "");
    if (digits.length < 8) {
      setMatchedCustomer(null);
      setPhoneKnown(false);
      setPhoneSuggestions([]);
      setCustomerId(null);
      setCustomerAddressId(null);
      setNewAddressMode(false);
      setAttachedHit(null);
      setAttachOpen(false);
      setLookupPending(false);
      return;
    }
    setLookupPending(true);
    lookupTimer.current = setTimeout(() => {
      void apiFetch(
        session,
        `/customers/phone-suggest?phone=${encodeURIComponent(digits)}`,
        { method: "GET" },
        onSession,
      ).then(async (response) => {
        setLookupPending(false);
        if (!response?.ok) {
          setPhoneSuggestions([]);
          setPhoneKnown(false);
          setMatchedCustomer(null);
          setCustomerId(null);
          return;
        }
        const body: unknown = await response.json().catch(() => null);
        const hits =
          body &&
          typeof body === "object" &&
          "customers" in body &&
          Array.isArray(body.customers)
            ? (body.customers as CustomerSearchHit[])
            : [];
        setPhoneSuggestions(hits);
        const exact = hits.find((hit) => hit.phone === digits) ?? null;
        if (exact) {
          setAttachedHit(null);
          setAttachOpen(false);
          setAttachHits([]);
          setAttachQuery("");
          void applyCustomerSelection(exact, { fillPhone: false });
          return;
        }
        setPhoneKnown(false);
        setMatchedCustomer(null);
        setCustomerAddressId(null);
        setAttachedHit((current) => {
          if (current) {
            setCustomerId(current.id);
            return current;
          }
          setCustomerId(null);
          return null;
        });
      });
    }, 250);
    return () => {
      if (lookupTimer.current) {
        clearTimeout(lookupTimer.current);
      }
    };
    // applyCustomerSelection is stable enough via closure; intentional deps.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [customerPhone, visible, session, onSession]);

  useEffect(() => {
    if (!visible || !attachOpen || phoneKnown) {
      return;
    }
    if (attachTimer.current) {
      clearTimeout(attachTimer.current);
    }
    const q = attachQuery.trim();
    if (q.length < 1) {
      setAttachHits([]);
      setAttachPending(false);
      return;
    }
    setAttachPending(true);
    attachTimer.current = setTimeout(() => {
      void apiFetch(
        session,
        `/customers/search?q=${encodeURIComponent(q)}`,
        { method: "GET" },
        onSession,
      ).then(async (response) => {
        setAttachPending(false);
        if (!response?.ok) {
          setAttachHits([]);
          return;
        }
        const body: unknown = await response.json().catch(() => null);
        if (
          body &&
          typeof body === "object" &&
          "customers" in body &&
          Array.isArray(body.customers)
        ) {
          setAttachHits(body.customers as CustomerSearchHit[]);
        } else {
          setAttachHits([]);
        }
      });
    }, 300);
    return () => {
      if (attachTimer.current) {
        clearTimeout(attachTimer.current);
      }
    };
  }, [attachQuery, attachOpen, phoneKnown, visible, session, onSession]);

  const previewFee = useMemo(() => {
    if (!rates) {
      return null;
    }
    const stops = Number(stopCount);
    if (!Number.isInteger(stops) || stops < 1) {
      return null;
    }
    const base =
      kind === "INTERNAL" ? rates.orderBaseFee : externalBaseFee.trim();
    if (!base) {
      return null;
    }
    try {
      return deliveryFeeFromStops(base, stops, rates.stopFee);
    } catch {
      return null;
    }
  }, [kind, stopCount, externalBaseFee, rates]);

  function reset() {
    setCustomerName("");
    setCustomerPhone("");
    setCustomerId(null);
    setCustomerAddressId(null);
    setNewAddressMode(false);
    setMatchedCustomer(null);
    setPhoneKnown(false);
    setPhoneSuggestions([]);
    setAttachOpen(false);
    setAttachQuery("");
    setAttachHits([]);
    setAttachedHit(null);
    setPurchases("");
    setPurchasePlace("");
    setAddressLine("");
    setInternalNotes("");
    setKind("INTERNAL");
    setStopCount("");
    setExternalBaseFee("");
    setError("");
    setFieldErrors({});
    setPending(false);
  }

  async function applyCustomerSelection(
    hit: CustomerSearchHit,
    options?: { fillPhone?: boolean; asAttach?: boolean },
  ) {
    if (options?.fillPhone !== false) {
      setCustomerPhone(hit.phone);
    }
    if (options?.asAttach) {
      setAttachedHit(hit);
      setPhoneKnown(false);
    } else {
      setAttachedHit(null);
      setPhoneKnown(true);
    }
    setCustomerId(hit.id);
    setAttachOpen(false);
    setAttachHits([]);
    setAttachQuery("");
    setPhoneSuggestions([]);
    if (hit.name?.trim()) {
      setCustomerName(hit.name);
    }
    const response = await apiFetch(
      session,
      `/customers/${hit.id}`,
      { method: "GET" },
      onSession,
    );
    if (!response?.ok) {
      setMatchedCustomer(null);
      return;
    }
    const body: unknown = await response.json().catch(() => null);
    if (
      body &&
      typeof body === "object" &&
      "customer" in body &&
      body.customer &&
      typeof body.customer === "object"
    ) {
      const detail = body.customer as CustomerDetail;
      setMatchedCustomer(detail);
      const preferred =
        detail.addresses.find((row) => row.isDefault) ??
        detail.addresses[0] ??
        null;
      if (preferred) {
        setNewAddressMode(false);
        setCustomerAddressId(preferred.id);
        setAddressLine(preferred.addressLine ?? "");
      } else {
        setCustomerAddressId(null);
        setAddressLine("");
        setNewAddressMode(true);
      }
    }
  }

  async function selectAttachHit(hit: CustomerSearchHit) {
    await applyCustomerSelection(hit, { fillPhone: false, asAttach: true });
  }

  const phoneDigits = customerPhone.replace(/\D/g, "");
  const isNewCustomer =
    !phoneKnown &&
    !attachedHit &&
    phoneDigits.length >= 10 &&
    phoneSuggestions.length === 0 &&
    !lookupPending;
  const showPhoneSuggestions =
    !phoneKnown &&
    !attachedHit &&
    phoneDigits.length >= 8 &&
    phoneSuggestions.length > 0;

  function clearFieldError(key: CreateFieldKey) {
    setFieldErrors((current) => {
      if (!current[key]) {
        return current;
      }
      const next = { ...current };
      delete next[key];
      return next;
    });
  }

  function rememberFieldOffset(key: CreateFieldKey) {
    return (event: LayoutChangeEvent) => {
      fieldOffset.current[key] = event.nativeEvent.layout.y;
    };
  }

  function validateFields(): Partial<Record<CreateFieldKey, string>> {
    const next: Partial<Record<CreateFieldKey, string>> = {};
    const phone = customerPhone.replace(/\D/g, "");
    if (phone.length < 10) {
      next.customerPhone = "أدخل رقم هاتف من 10 أرقام";
    } else if (phone.length > 15) {
      next.customerPhone = "رقم الهاتف طويل جدًا";
    }
    const stops = Number(stopCount);
    if (
      !stopCount.trim() ||
      !Number.isInteger(stops) ||
      stops < 1 ||
      stops > 100
    ) {
      next.stopCount = "أدخل عدد نقاط توقف من 1 إلى 100";
    }
    if (kind === "EXTERNAL" && !externalBaseFee.trim()) {
      next.externalBaseFee = "أدخل السعر الأساسي الخارجي";
    }
    return next;
  }

  function scrollToField(key: CreateFieldKey) {
    const y = fieldOffset.current[key];
    if (y === undefined) {
      return;
    }
    scrollRef.current?.scrollTo({
      y: Math.max(0, y - 16),
      animated: true,
    });
  }

  const showNameField = !phoneKnown && !attachedHit;
  const hasSavedAddresses = Boolean(
    matchedCustomer && matchedCustomer.addresses.length > 0,
  );
  const showAddressInput = hasSavedAddresses
    ? newAddressMode
    : !phoneKnown ||
      Boolean(matchedCustomer && matchedCustomer.addresses.length === 0);

  function focusChain(): FocusKey[] {
    const keys: FocusKey[] = ["customerPhone"];
    if (showNameField) {
      keys.push("customerName");
    }
    if (showAddressInput) {
      keys.push("addressLine");
    }
    keys.push("stopCount");
    if (kind === "EXTERNAL") {
      keys.push("externalBaseFee");
    }
    keys.push("purchases", "purchasePlace", "internalNotes");
    return keys;
  }

  function focusNext(current: FocusKey) {
    const keys = focusChain();
    const start = keys.indexOf(current);
    for (let index = start + 1; index < keys.length; index += 1) {
      const key = keys[index];
      const node = key ? inputRefs.current[key] : null;
      if (node) {
        node.focus();
        return;
      }
    }
    void submit();
  }

  function liftField() {
    focusedField.current?.measureInWindow((_x, y, _w, height) => {
      const topSafe = 96;
      if (y < topSafe) {
        scrollRef.current?.scrollTo({
          y: Math.max(0, scrollY.current - (topSafe - y)),
          animated: true,
        });
        return;
      }
      const overlap = y + height + 96 - keyboardTop.current;
      if (overlap > 0) {
        scrollRef.current?.scrollTo({
          y: Math.max(0, scrollY.current + overlap),
          animated: true,
        });
      }
    });
  }

  function onFieldFocus(node: View | null) {
    if (!node) {
      return;
    }
    focusedField.current = node;
    requestAnimationFrame(liftField);
    setTimeout(liftField, 80);
    setTimeout(liftField, 220);
  }

  useEffect(() => {
    function onShow(event: KeyboardEvent) {
      const top = event.endCoordinates.screenY;
      keyboardTop.current = top;
      if (Platform.OS === "ios") {
        setKeyboardInset(0);
        return;
      }
      const windowHeight = Dimensions.get("window").height;
      const resized = windowHeight < windowBeforeKeyboard.current - 40;
      setKeyboardInset(resized ? 0 : Math.max(0, windowHeight - top));
    }
    function onHide() {
      keyboardTop.current = Dimensions.get("window").height;
      windowBeforeKeyboard.current = Dimensions.get("window").height;
      setKeyboardInset(0);
      focusedField.current = null;
    }
    const show = Keyboard.addListener(
      Platform.OS === "ios" ? "keyboardWillShow" : "keyboardDidShow",
      onShow,
    );
    const shown = Keyboard.addListener("keyboardDidShow", (event) => {
      keyboardTop.current = event.endCoordinates.screenY;
      requestAnimationFrame(liftField);
    });
    const hide = Keyboard.addListener(
      Platform.OS === "ios" ? "keyboardWillHide" : "keyboardDidHide",
      onHide,
    );
    return () => {
      show.remove();
      shown.remove();
      hide.remove();
    };
  }, []);

  useEffect(() => {
    if (keyboardInset === 0) {
      return;
    }
    const frame = requestAnimationFrame(liftField);
    return () => cancelAnimationFrame(frame);
  }, [keyboardInset]);

  async function submit() {
    const nextErrors = validateFields();
    setFieldErrors(nextErrors);
    setError("");
    const firstInvalid = CREATE_FIELD_ORDER.find((key) => nextErrors[key]);
    if (firstInvalid) {
      requestAnimationFrame(() => scrollToField(firstInvalid));
      return;
    }
    setPending(true);
    const stops = Number(stopCount);
    const selectedAddress =
      !newAddressMode && customerAddressId && matchedCustomer
        ? matchedCustomer.addresses.find((row) => row.id === customerAddressId)
        : null;
    const response = await apiFetch(
      session,
      "/orders",
      {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          customerName,
          customerPhone,
          customerId,
          customerAddressId: newAddressMode ? null : customerAddressId,
          purchases,
          purchasePlace,
          addressLine,
          internalNotes,
          latitude: selectedAddress?.latitude ?? null,
          longitude: selectedAddress?.longitude ?? null,
          kind,
          stopCount: stops,
          ...(kind === "EXTERNAL" ? { externalBaseFee } : {}),
        }),
      },
      onSession,
    );
    setPending(false);
    if (!response) {
      setError("تعذر الاتصال بالخادم");
      return;
    }
    if (!response.ok) {
      const body: unknown = await response.json().catch(() => null);
      setError(messageOf(body));
      return;
    }
    reset();
    onDone();
  }

  return (
    <Modal visible={visible} animationType="slide" onRequestClose={onClose}>
      <RtlHost style={styles.modalScreen}>
      <KeyboardAvoidingView
        style={styles.modalScreen}
        behavior={Platform.OS === "ios" ? "padding" : undefined}
      >
        <View style={styles.modalHeader}>
          <Text style={styles.modalTitle} numberOfLines={1}>
            طلب جديد
          </Text>
          <Pressable
            style={styles.modalCloseHit}
            onPress={onClose}
            accessibilityRole="button"
            accessibilityLabel="إغلاق"
            hitSlop={8}
          >
            <Ionicons name="close" size={24} color={theme.text} />
          </Pressable>
        </View>
        <ScrollView
          ref={scrollRef}
          contentContainerStyle={[
            styles.modalBody,
            keyboardInset > 0 ? { paddingBottom: keyboardInset + 24 } : null,
          ]}
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode="none"
          onScroll={(event) => {
            scrollY.current = event.nativeEvent.contentOffset.y;
          }}
          scrollEventThrottle={16}
        >
          {error ? <Text style={styles.error}>{error}</Text> : null}
          <Field
            ref={(node) => {
              fieldNodes.current.customerPhone = node;
            }}
            label="هاتف الزبون"
            error={fieldErrors.customerPhone}
            onLayout={rememberFieldOffset("customerPhone")}
          >
            <TextInput
              ref={(node) => {
                inputRefs.current.customerPhone = node;
              }}
              style={[
                styles.input,
                styles.ltrInput,
                fieldErrors.customerPhone ? styles.inputInvalid : null,
              ]}
              value={customerPhone}
              onChangeText={(value) => {
                setCustomerPhone(value);
                clearFieldError("customerPhone");
              }}
              keyboardType="phone-pad"
              returnKeyType="next"
              enterKeyHint="next"
              blurOnSubmit={false}
              onSubmitEditing={() => focusNext("customerPhone")}
              onFocus={() => onFieldFocus(fieldNodes.current.customerPhone ?? null)}
              textAlign="left"
            />
            {lookupPending ? (
              <Text style={styles.hint}>جاري البحث…</Text>
            ) : phoneKnown && matchedCustomer ? (
              <View style={styles.matchedBox}>
                <Text style={styles.hint}>
                  زبون مسجّل:{" "}
                  {matchedCustomer.name?.trim() || matchedCustomer.phone}
                </Text>
                {(matchedCustomer.phones?.length ?? 0) > 0 ? (
                  <Text style={styles.attachHitPhoneExtra}>
                    {matchedCustomer.phones.map((row) => row.phone).join(" · ")}
                  </Text>
                ) : null}
              </View>
            ) : attachedHit ? (
              <View style={styles.matchedBox}>
                <Text style={styles.hint}>
                  سيُضاف الرقم لـ{" "}
                  {attachedHit.name?.trim() || attachedHit.phone}
                </Text>
                {(attachedHit.phones?.length ?? 0) > 1 ? (
                  <Text style={styles.attachHitPhoneExtra}>
                    {attachedHit.phones.join(" · ")}
                  </Text>
                ) : null}
              </View>
            ) : isNewCustomer ? (
              <Text style={styles.hint}>زبون جديد — أدخل العنوان فقط</Text>
            ) : phoneDigits.length >= 8 ? (
              <Text style={styles.hint}>اكتب الرقم أو اختر من الاقتراحات</Text>
            ) : null}
            {showPhoneSuggestions ? (
              <View style={styles.attachBox}>
                {phoneSuggestions.map((hit) => (
                  <Pressable
                    key={`${hit.id}-${hit.phone}`}
                    style={styles.attachHit}
                    onPress={() => void applyCustomerSelection(hit)}
                    accessibilityRole="button"
                  >
                    <View style={styles.attachAvatar}>
                      <Text style={styles.attachAvatarText}>{hit.initials}</Text>
                    </View>
                    <View style={styles.attachHitBody}>
                      <Text style={styles.attachHitName}>
                        {hit.name?.trim() || "بدون اسم"}
                      </Text>
                      <Text style={styles.attachHitPhone}>{hit.phone}</Text>
                      {(hit.phones?.length ?? 0) > 1 ? (
                        <Text style={styles.attachHitPhoneExtra}>
                          {hit.phones
                            .filter((phone) => phone !== hit.phone)
                            .join(" · ")}
                        </Text>
                      ) : null}
                      {hit.addressLabel || hit.addressLine ? (
                        <Text style={styles.attachHitAddress} numberOfLines={2}>
                          {hit.addressLabel || "عنوان"}
                          {hit.addressLine ? `\n${hit.addressLine}` : ""}
                        </Text>
                      ) : null}
                    </View>
                  </Pressable>
                ))}
              </View>
            ) : null}
            {isNewCustomer || (attachedHit && !phoneKnown) ? (
              <Pressable
                onPress={() => {
                  setAttachOpen((open) => !open);
                  if (attachedHit) {
                    setAttachedHit(null);
                    setCustomerId(null);
                    setMatchedCustomer(null);
                    setCustomerAddressId(null);
                  }
                }}
                accessibilityRole="button"
              >
                <Text style={styles.attachLink}>
                  {attachOpen
                    ? "إلغاء الربط بزبون موجود"
                    : "إضافة الرقم لزبون موجود"}
                </Text>
              </Pressable>
            ) : null}
            {attachOpen && !phoneKnown ? (
              <View style={styles.attachBox}>
                <TextInput
                  style={[styles.input, styles.attachSearch]}
                  value={attachQuery}
                  onChangeText={setAttachQuery}
                  placeholder="ابحث باسم الزبون"
                  textAlign="right"
                />
                {attachPending ? (
                  <Text style={styles.hint}>جاري البحث…</Text>
                ) : null}
                {attachHits.map((hit) => (
                  <Pressable
                    key={hit.id}
                    style={styles.attachHit}
                    onPress={() => void selectAttachHit(hit)}
                    accessibilityRole="button"
                  >
                    <View style={styles.attachAvatar}>
                      <Text style={styles.attachAvatarText}>{hit.initials}</Text>
                    </View>
                    <View style={styles.attachHitBody}>
                      <Text style={styles.attachHitName}>
                        {hit.name?.trim() || "بدون اسم"}
                      </Text>
                      <Text style={styles.attachHitPhone}>{hit.phone}</Text>
                      {(hit.phones?.length ?? 0) > 1 ? (
                        <Text style={styles.attachHitPhoneExtra}>
                          {hit.phones
                            .filter((phone) => phone !== hit.phone)
                            .join(" · ")}
                        </Text>
                      ) : null}
                    </View>
                  </Pressable>
                ))}
                {!attachPending &&
                attachQuery.trim().length > 0 &&
                attachHits.length === 0 ? (
                  <Text style={styles.hint}>لا نتائج بهذا الاسم</Text>
                ) : null}
              </View>
            ) : null}
          </Field>
          {showNameField ? (
            <Field
              ref={(node) => {
                fieldNodes.current.customerName = node;
              }}
              label="اسم الزبون"
            >
              <TextInput
                ref={(node) => {
                  inputRefs.current.customerName = node;
                }}
                style={styles.input}
                value={customerName}
                onChangeText={setCustomerName}
                placeholder="اختياري"
                textAlign="right"
                returnKeyType="next"
                enterKeyHint="next"
                blurOnSubmit={false}
                onSubmitEditing={() => focusNext("customerName")}
                onFocus={() =>
                  onFieldFocus(fieldNodes.current.customerName ?? null)
                }
              />
            </Field>
          ) : null}
          {matchedCustomer && matchedCustomer.addresses.length > 0 ? (
            <Field label="عنوان محفوظ">
              <View style={styles.addressPickList}>
                {matchedCustomer.addresses.map((address) => {
                  const selected =
                    !newAddressMode && customerAddressId === address.id;
                  const title =
                    address.label ||
                    address.areaLabel ||
                    "عنوان";
                  const line = address.addressLine
                    ? address.label && address.areaLabel
                      ? `${address.areaLabel} — ${address.addressLine}`
                      : address.addressLine
                    : address.label
                      ? address.areaLabel
                      : null;
                  return (
                    <Pressable
                      key={address.id}
                      style={[
                        styles.addressPick,
                        selected ? styles.addressPickOn : null,
                      ]}
                      onPress={() => {
                        setNewAddressMode(false);
                        setCustomerAddressId(address.id);
                        setAddressLine(address.addressLine ?? "");
                      }}
                    >
                      <Text
                        style={[
                          styles.addressPickTitle,
                          selected ? styles.kindChipTextOn : null,
                        ]}
                      >
                        {title}
                        {address.isDefault ? " · افتراضي" : ""}
                      </Text>
                      {line ? (
                        <Text
                          style={[
                            styles.addressPickLine,
                            selected ? styles.kindChipTextOn : null,
                          ]}
                          numberOfLines={2}
                        >
                          {line}
                        </Text>
                      ) : null}
                    </Pressable>
                  );
                })}
                <Pressable
                  style={[
                    styles.addressPick,
                    newAddressMode ? styles.addressPickOn : null,
                  ]}
                  onPress={() => {
                    setNewAddressMode(true);
                    setCustomerAddressId(null);
                    setAddressLine("");
                  }}
                  accessibilityRole="button"
                >
                  <Text
                    style={[
                      styles.addressPickTitle,
                      newAddressMode ? styles.kindChipTextOn : null,
                    ]}
                  >
                    عنوان آخر
                  </Text>
                </Pressable>
              </View>
              {newAddressMode ? (
                <>
                  <View
                    collapsable={false}
                    ref={(node) => {
                      fieldNodes.current.addressLine = node;
                    }}
                  >
                  <TextInput
                    ref={(node) => {
                      inputRefs.current.addressLine = node;
                    }}
                    style={[styles.input, { marginTop: 8 }]}
                    value={addressLine}
                    onChangeText={setAddressLine}
                    placeholder="المنطقة ثم تفاصيل العنوان"
                    textAlign="right"
                    returnKeyType="next"
                    enterKeyHint="next"
                    blurOnSubmit={false}
                    onSubmitEditing={() => focusNext("addressLine")}
                    onFocus={() =>
                      onFieldFocus(fieldNodes.current.addressLine ?? null)
                    }
                  />
                  </View>
                  <Text style={styles.hint}>
                    أول كلمة = المنطقة، والتسمية الافتراضية: المنزل — يُضاف عند
                    إنشاء الطلب
                  </Text>
                </>
              ) : null}
            </Field>
          ) : !phoneKnown ||
            (matchedCustomer && matchedCustomer.addresses.length === 0) ? (
            <Field
              ref={(node) => {
                fieldNodes.current.addressLine = node;
              }}
              label="العنوان"
            >
              <TextInput
                ref={(node) => {
                  inputRefs.current.addressLine = node;
                }}
                style={styles.input}
                value={addressLine}
                onChangeText={setAddressLine}
                placeholder="المنطقة ثم تفاصيل العنوان"
                textAlign="right"
                returnKeyType="next"
                enterKeyHint="next"
                blurOnSubmit={false}
                onSubmitEditing={() => focusNext("addressLine")}
                onFocus={() =>
                  onFieldFocus(fieldNodes.current.addressLine ?? null)
                }
              />
              <Text style={styles.hint}>
                أول كلمة تُحفظ كاسم المنطقة، والوسم الافتراضي: المنزل
              </Text>
            </Field>
          ) : null}
          <Field label="نوع الطلب">
            <View style={styles.kindRow}>
              {ORDER_KINDS.map((value) => (
                <Pressable
                  key={value}
                  style={[
                    styles.kindChip,
                    kind === value ? styles.kindChipOn : null,
                  ]}
                  onPress={() => {
                    setKind(value);
                    if (value === "INTERNAL") {
                      clearFieldError("externalBaseFee");
                    }
                  }}
                >
                  <Text
                    style={[
                      styles.kindChipText,
                      kind === value ? styles.kindChipTextOn : null,
                    ]}
                  >
                    {ORDER_KIND_LABELS[value]}
                  </Text>
                </Pressable>
              ))}
            </View>
          </Field>
          <Field
            ref={(node) => {
              fieldNodes.current.stopCount = node;
            }}
            label="عدد نقاط التوقف"
            error={fieldErrors.stopCount}
            onLayout={rememberFieldOffset("stopCount")}
          >
            <TextInput
              ref={(node) => {
                inputRefs.current.stopCount = node;
              }}
              style={[
                styles.input,
                styles.ltrInput,
                fieldErrors.stopCount ? styles.inputInvalid : null,
              ]}
              value={stopCount}
              onChangeText={(value) => {
                setStopCount(value);
                clearFieldError("stopCount");
              }}
              keyboardType="numeric"
              returnKeyType="next"
              enterKeyHint="next"
              blurOnSubmit={false}
              onSubmitEditing={() => focusNext("stopCount")}
              onFocus={() => onFieldFocus(fieldNodes.current.stopCount ?? null)}
              placeholder="مثلاً 1"
              placeholderTextColor={theme.muted}
              textAlign="left"
            />
          </Field>
          {kind === "EXTERNAL" ? (
            <Field
              ref={(node) => {
                fieldNodes.current.externalBaseFee = node;
              }}
              label="السعر الأساسي الخارجي"
              error={fieldErrors.externalBaseFee}
              onLayout={rememberFieldOffset("externalBaseFee")}
            >
              <TextInput
                ref={(node) => {
                  inputRefs.current.externalBaseFee = node;
                }}
                style={[
                  styles.input,
                  styles.ltrInput,
                  fieldErrors.externalBaseFee ? styles.inputInvalid : null,
                ]}
                value={externalBaseFee}
                onChangeText={(value) => {
                  setExternalBaseFee(value);
                  clearFieldError("externalBaseFee");
                }}
                keyboardType="numeric"
                returnKeyType="next"
                enterKeyHint="next"
                blurOnSubmit={false}
                onSubmitEditing={() => focusNext("externalBaseFee")}
                onFocus={() =>
                  onFieldFocus(fieldNodes.current.externalBaseFee ?? null)
                }
                textAlign="left"
              />
            </Field>
          ) : null}
          <Text style={styles.feePreview}>
            أجرة التوصيل المحسوبة: {previewFee ?? "—"}
          </Text>
          <Field
            ref={(node) => {
              fieldNodes.current.purchases = node;
            }}
            label="المشتريات (اختياري)"
            error={fieldErrors.purchases}
            onLayout={rememberFieldOffset("purchases")}
          >
            <TextInput
              ref={(node) => {
                inputRefs.current.purchases = node;
              }}
              style={[
                styles.input,
                styles.textarea,
                fieldErrors.purchases ? styles.inputInvalid : null,
              ]}
              value={purchases}
              onChangeText={(value) => {
                setPurchases(value);
                clearFieldError("purchases");
              }}
              multiline
              blurOnSubmit={false}
              returnKeyType="default"
              enterKeyHint="enter"
              submitBehavior="newline"
              onFocus={() => onFieldFocus(fieldNodes.current.purchases ?? null)}
              textAlignVertical="top"
              textAlign="right"
              placeholder={"حليب\nخبز\nبيض"}
            />
            <Text style={styles.hint}>
              اختياري — كل سطر بند، وإنتر ينزل سطراً جديداً. يمكن تركه فارغًا
              ليضيف الكابتن البنود مع الأسعار
            </Text>
          </Field>
          <Field
            ref={(node) => {
              fieldNodes.current.purchasePlace = node;
            }}
            label="عنوان جلب المشتريات"
          >
            <TextInput
              ref={(node) => {
                inputRefs.current.purchasePlace = node;
              }}
              style={styles.input}
              value={purchasePlace}
              onChangeText={setPurchasePlace}
              placeholder="اختياري"
              textAlign="right"
              returnKeyType="next"
              enterKeyHint="next"
              blurOnSubmit={false}
              onSubmitEditing={() => focusNext("purchasePlace")}
              onFocus={() =>
                onFieldFocus(fieldNodes.current.purchasePlace ?? null)
              }
            />
          </Field>
          <Field
            ref={(node) => {
              fieldNodes.current.internalNotes = node;
            }}
            label="ملاحظة داخلية"
          >
            <TextInput
              ref={(node) => {
                inputRefs.current.internalNotes = node;
              }}
              style={styles.input}
              value={internalNotes}
              onChangeText={setInternalNotes}
              textAlign="right"
              returnKeyType="done"
              enterKeyHint="done"
              onSubmitEditing={() => focusNext("internalNotes")}
              onFocus={() =>
                onFieldFocus(fieldNodes.current.internalNotes ?? null)
              }
            />
          </Field>
          <Pressable
            style={[styles.submit, pending ? styles.submitBusy : null]}
            disabled={pending}
            onPress={() => void submit()}
            accessibilityRole="button"
            accessibilityState={{ busy: pending, disabled: pending }}
          >
            {pending ? (
              <ButtonSpinner light />
            ) : (
              <Text style={styles.submitText}>إنشاء الطلب</Text>
            )}
          </Pressable>
        </ScrollView>
      </KeyboardAvoidingView>
      </RtlHost>
    </Modal>
  );
}

const Field = forwardRef(function Field(
  {
    label,
    error,
    onLayout,
    children,
  }: {
    label: string;
    error?: string;
    onLayout?: (event: LayoutChangeEvent) => void;
    children: ReactNode;
  },
  ref: Ref<View>,
) {
  const styles = useStyles();
  return (
    <View ref={ref as never} collapsable={false} style={styles.field} onLayout={onLayout}>
      <Text style={styles.fieldLabel}>{label}</Text>
      {children}
      {error ? (
        <Text style={styles.fieldError} accessibilityRole="alert">
          {error}
        </Text>
      ) : null}
    </View>
  );
});

function toneStyle(
  sheet: {
    toneWarm: object;
    toneSoft: object;
    toneOk: object;
    toneDanger: object;
  },
  tone: "warm" | "soft" | "ok" | "danger",
) {
  if (tone === "warm") {
    return sheet.toneWarm;
  }
  if (tone === "ok") {
    return sheet.toneOk;
  }
  if (tone === "danger") {
    return sheet.toneDanger;
  }
  return sheet.toneSoft;
}

function messageOf(body: unknown): string {
  if (
    body &&
    typeof body === "object" &&
    "error" in body &&
    body.error &&
    typeof body.error === "object" &&
    "message" in body.error &&
    typeof body.error.message === "string"
  ) {
    return body.error.message;
  }
  return "تعذر إكمال العملية";
}

function isCountsBody(
  body: unknown,
): body is { counts: StatusCounts; needsInvoiceCount?: number } {
  return (
    !!body &&
    typeof body === "object" &&
    "counts" in body &&
    !!body.counts &&
    typeof body.counts === "object"
  );
}

function isOrdersBody(
  body: unknown,
): body is {
  orders: OrderListItem[];
  counts: StatusCounts;
  needsInvoiceCount?: number;
} {
  return (
    !!body &&
    typeof body === "object" &&
    "orders" in body &&
    Array.isArray(body.orders) &&
    "counts" in body &&
    !!body.counts &&
    typeof body.counts === "object"
  );
}

function isDetailBody(body: unknown): body is { order: OrderDetail } {
  return (
    !!body &&
    typeof body === "object" &&
    "order" in body &&
    !!body.order &&
    typeof body.order === "object"
  );
}

function isSettingsBody(
  body: unknown,
): body is {
  settings: { orderBaseFee: string; stopFee: string; waitBlockFee: string };
} {
  return (
    !!body &&
    typeof body === "object" &&
    "settings" in body &&
    !!body.settings &&
    typeof body.settings === "object" &&
    "orderBaseFee" in body.settings &&
    "stopFee" in body.settings &&
    "waitBlockFee" in body.settings &&
    typeof body.settings.waitBlockFee === "string"
  );
}

const FAB_SIZE = 64;
const DOCK_HEIGHT = 72;
const DOCK_BOTTOM = 18;

const useStyles = createStyles((theme) => ({
  screen: { flex: 1, backgroundColor: theme.background, direction: "rtl" },
  controllerMainPane: { flex: 1 },
  chromeHidden: { opacity: 0 },
  content: {
    flexGrow: 1,
    paddingHorizontal: 20,
    paddingTop: 16,
    direction: "rtl",
  },
  section: { gap: 14, alignItems: "stretch", width: "100%" },
  screenTitle: {
    width: "100%",
    color: theme.text,
    fontSize: 24,
    fontWeight: "700",
    writingDirection: "rtl",
    textAlign: "right",
    marginBottom: 4,
    alignSelf: "stretch",
  },
  totalCard: {
    width: "100%",
    borderRadius: 20,
    padding: 20,
    backgroundColor: theme.primaryButton,
    gap: 4,
    alignItems: "stretch",
  },
  totalLabel: {
    width: "100%",
    color: theme.onPrimarySoft,
    fontSize: 14,
    fontWeight: "600",
    writingDirection: "rtl",
    textAlign: "right",
  },
  totalValue: {
    width: "100%",
    color: theme.onPrimary,
    fontSize: 40,
    fontWeight: "800",
    writingDirection: "ltr",
    textAlign: "right",
  },
  totalHint: {
    width: "100%",
    color: theme.onPrimaryMuted,
    fontSize: 13,
    writingDirection: "rtl",
    textAlign: "right",
  },
  statsGrid: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 10,
  },
  statCard: {
    width: "48%",
    flexGrow: 1,
    minWidth: 140,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: theme.border,
    paddingVertical: 16,
    paddingHorizontal: 14,
    gap: 4,
    alignItems: "stretch",
  },
  toneWarm: { backgroundColor: theme.warmBg },
  toneSoft: { backgroundColor: theme.surface },
  toneOk: { backgroundColor: theme.okBg },
  toneDanger: { backgroundColor: theme.dangerBg },
  statValue: {
    width: "100%",
    color: theme.text,
    fontSize: 28,
    fontWeight: "800",
    writingDirection: "ltr",
    textAlign: "right",
  },
  statLabel: {
    width: "100%",
    color: theme.muted,
    fontSize: 14,
    fontWeight: "600",
    writingDirection: "rtl",
    textAlign: "right",
  },
  list: { gap: 10, width: "100%", alignItems: "stretch" },
  orderCard: {
    width: "100%",
    borderRadius: 16,
    borderWidth: 1,
    borderColor: theme.border,
    backgroundColor: theme.surface,
    padding: 14,
    gap: 6,
    alignItems: "stretch",
    direction: "rtl",
  },
  orderTop: {
    width: "100%",
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8,
  },
  orderCode: {
    flex: 1,
    color: theme.text,
    fontSize: 17,
    fontWeight: "700",
    writingDirection: "ltr",
    textAlign: "right",
  },
  badge: {
    flexShrink: 0,
    borderRadius: 999,
    backgroundColor: theme.warmBg,
    paddingHorizontal: 10,
    paddingVertical: 4,
  },
  badgeText: {
    color: theme.primary,
    fontSize: 12,
    fontWeight: "700",
    writingDirection: "rtl",
    textAlign: "right",
  },
  orderLine: {
    width: "100%",
    color: theme.text,
    fontSize: 15,
    writingDirection: "rtl",
    textAlign: "right",
  },
  orderMeta: {
    width: "100%",
    color: theme.muted,
    fontSize: 13,
    writingDirection: "rtl",
    textAlign: "right",
  },
  orderFee: {
    width: "100%",
    color: theme.primary,
    fontSize: 13,
    fontWeight: "700",
    writingDirection: "rtl",
    textAlign: "right",
  },
  boardTabs: {
    gap: 8,
    paddingVertical: 4,
    width: "100%",
  },
  boardTabRow: {
    flexDirection: "row",
    justifyContent: "flex-start",
    gap: 8,
    width: "100%",
  },
  boardTab: {
    position: "relative",
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: theme.border,
    backgroundColor: theme.surface,
  },
  boardTabOn: {
    backgroundColor: theme.warmBg,
    borderColor: theme.primary,
  },
  alertDot: {
    position: "absolute",
    top: 4,
    left: 6,
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: theme.dangerStrong,
    borderWidth: 1.5,
    borderColor: theme.surface,
  },
  boardTabText: {
    color: theme.muted,
    fontSize: 13,
    fontWeight: "700",
    writingDirection: "rtl",
    textAlign: "right",
  },
  boardTabTextOn: { color: theme.primary },
  countPill: {
    minWidth: 22,
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 999,
    backgroundColor: theme.surfaceMuted,
    alignItems: "center",
  },
  countPillOn: { backgroundColor: theme.primaryButton },
  countPillText: {
    color: theme.muted,
    fontSize: 11,
    fontWeight: "800",
    writingDirection: "ltr",
    textAlign: "center",
  },
  countPillTextOn: { color: theme.onPrimary },
  invoiceSent: {
    width: "100%",
    color: theme.okFg,
    fontSize: 12,
    fontWeight: "700",
    writingDirection: "rtl",
    textAlign: "right",
  },
  invoicePending: {
    width: "100%",
    color: theme.secondary,
    fontSize: 12,
    fontWeight: "700",
    writingDirection: "rtl",
    textAlign: "right",
  },
  orderActions: {
    marginTop: 6,
    width: "100%",
    flexDirection: "row",
    flexWrap: "wrap",
    justifyContent: "flex-start",
    gap: 8,
  },
  actionButton: {
    minHeight: 40,
    paddingHorizontal: 12,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: theme.border,
    backgroundColor: theme.warmBg,
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
  },
  actionPrimary: {
    backgroundColor: theme.whatsapp,
    borderColor: theme.whatsapp,
  },
  actionDanger: {
    backgroundColor: theme.dangerBg,
    borderColor: theme.dangerBorder,
  },
  actionSent: {
    backgroundColor: theme.warmBg,
    borderColor: theme.primary,
  },
  actionText: {
    color: theme.primary,
    fontSize: 13,
    fontWeight: "700",
    writingDirection: "rtl",
    textAlign: "right",
  },
  actionPrimaryText: {
    color: theme.onPrimary,
    fontSize: 13,
    fontWeight: "700",
    writingDirection: "rtl",
    textAlign: "right",
  },
  actionDangerText: {
    color: theme.dangerFg,
    fontSize: 13,
    fontWeight: "700",
    writingDirection: "rtl",
    textAlign: "right",
  },
  confirmScrim: {
    flex: 1,
    direction: "rtl",
    backgroundColor: "rgba(15, 23, 42, 0.55)",
    justifyContent: "center",
    paddingHorizontal: 20,
  },
  confirmCard: {
    borderRadius: 20,
    backgroundColor: theme.surface,
    padding: 20,
    gap: 10,
    borderWidth: 1,
    borderColor: theme.border,
    direction: "rtl",
  },
  confirmIconWrap: {
    width: 52,
    height: 52,
    borderRadius: 16,
    backgroundColor: theme.dangerBg,
    alignItems: "center",
    justifyContent: "center",
    alignSelf: "flex-start",
  },
  confirmTitle: {
    width: "100%",
    color: theme.text,
    fontSize: 20,
    fontWeight: "800",
    writingDirection: "rtl",
    textAlign: "right",
  },
  confirmMessage: {
    width: "100%",
    color: theme.muted,
    fontSize: 14,
    lineHeight: 22,
    writingDirection: "rtl",
    textAlign: "right",
  },
  confirmCode: {
    color: theme.text,
    fontWeight: "800",
    writingDirection: "ltr",
  },
  confirmLabel: {
    width: "100%",
    marginTop: 4,
    color: theme.text,
    fontSize: 13,
    fontWeight: "700",
    writingDirection: "rtl",
    textAlign: "right",
  },
  confirmInput: {
    minHeight: 88,
    textAlignVertical: "top",
    paddingTop: 12,
  },
  confirmActions: {
    marginTop: 8,
    gap: 8,
  },
  confirmDanger: {
    minHeight: 48,
    borderRadius: 14,
    backgroundColor: theme.secondary,
    alignItems: "center",
    justifyContent: "center",
  },
  confirmDangerText: {
    color: theme.onPrimary,
    fontSize: 15,
    fontWeight: "800",
    writingDirection: "rtl",
  },
  confirmQuiet: {
    minHeight: 44,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: theme.border,
    backgroundColor: theme.surface,
    alignItems: "center",
    justifyContent: "center",
  },
  confirmQuietText: {
    color: theme.text,
    fontSize: 14,
    fontWeight: "700",
    writingDirection: "rtl",
  },
  purchaseList: { gap: 8 },
  purchaseItem: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 12,
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: theme.border,
    backgroundColor: theme.warmBg,
  },
  purchaseDesc: {
    flex: 1,
    color: theme.text,
    fontSize: 15,
    writingDirection: "rtl",
    textAlign: "right",
  },
  purchaseAmount: {
    color: theme.primary,
    fontSize: 14,
    fontWeight: "700",
    writingDirection: "ltr",
    textAlign: "right",
  },
  invoiceBox: {
    marginTop: 8,
    borderWidth: 1,
    borderColor: theme.accent,
    borderRadius: 12,
    backgroundColor: theme.warmBg,
    padding: 12,
    gap: 8,
  },
  invoiceRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 12,
  },
  invoiceLabel: {
    flex: 1,
    color: theme.text,
    fontSize: 14,
    writingDirection: "rtl",
    textAlign: "right",
  },
  invoiceValue: {
    color: theme.text,
    fontSize: 14,
    fontWeight: "700",
    writingDirection: "ltr",
    textAlign: "right",
  },
  invoiceTotal: {
    marginTop: 4,
    paddingTop: 8,
    borderTopWidth: 1,
    borderTopColor: theme.warmBorder,
  },
  invoiceTotalLabel: {
    color: theme.text,
    fontSize: 15,
    fontWeight: "700",
    writingDirection: "rtl",
    textAlign: "right",
  },
  invoiceTotalValue: {
    color: theme.primary,
    fontSize: 16,
    fontWeight: "700",
    writingDirection: "ltr",
    textAlign: "right",
  },
  sectionLabel: {
    color: theme.text,
    fontSize: 14,
    fontWeight: "700",
    writingDirection: "rtl",
    textAlign: "right",
  },
  empty: {
    width: "100%",
    marginTop: 24,
    color: theme.muted,
    textAlign: "right",
    writingDirection: "rtl",
  },
  error: {
    padding: 12,
    borderRadius: 12,
    backgroundColor: theme.dangerBg,
    color: theme.dangerFg,
    writingDirection: "rtl",
    textAlign: "right",
  },
  quiet: {
    marginTop: 12,
    height: 48,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: theme.border,
    backgroundColor: theme.surface,
    alignItems: "center",
    justifyContent: "center",
  },
  quietText: { color: theme.text, fontWeight: "700" },
  dock: {
    position: "absolute",
    left: 0,
    right: 0,
    bottom: 0,
    alignItems: "center",
    zIndex: 30,
    elevation: 30,
  },
  dockBar: {
    position: "absolute",
    left: 16,
    right: 16,
    height: DOCK_HEIGHT,
    flexDirection: "row",
    alignItems: "center",
    borderRadius: 28,
    borderWidth: 1,
    borderColor: theme.border,
    backgroundColor: theme.surface,
    shadowColor: theme.shadow,
    shadowOpacity: 0.14,
    shadowRadius: 18,
    shadowOffset: { width: 0, height: 8 },
    elevation: 10,
    paddingHorizontal: 8,
  },
  dockTab: {
    flex: 1,
    minHeight: 48,
    alignItems: "center",
    justifyContent: "center",
    gap: 2,
  },
  dockIconWrap: {
    width: 28,
    height: 28,
    alignItems: "center",
    justifyContent: "center",
  },
  dockBadge: {
    position: "absolute",
    top: -4,
    end: -8,
    minWidth: 18,
    height: 18,
    paddingHorizontal: 4,
    borderRadius: 999,
    backgroundColor: theme.dangerStrong,
    alignItems: "center",
    justifyContent: "center",
    borderWidth: 1.5,
    borderColor: theme.surface,
    overflow: "hidden",
  },
  dockBadgeText: {
    color: theme.onPrimary,
    fontSize: 10,
    fontWeight: "800",
    lineHeight: 14,
    textAlign: "center",
    textAlignVertical: "center",
    writingDirection: "ltr",
    width: "100%",
  },
  dockSpacer: { width: FAB_SIZE + 12 },
  dockPressed: { opacity: 0.65 },
  dockLabel: {
    color: theme.muted,
    fontSize: 11,
    fontWeight: "700",
    textAlign: "center",
    lineHeight: 16,
  },
  dockLabelOn: { color: theme.primary },
  fab: {
    position: "absolute",
    width: FAB_SIZE,
    height: FAB_SIZE,
    borderRadius: FAB_SIZE / 2,
    backgroundColor: theme.primaryButton,
    alignItems: "center",
    justifyContent: "center",
    borderWidth: 4,
    borderColor: theme.background,
    shadowColor: theme.primary,
    shadowOpacity: 0.35,
    shadowRadius: 12,
    shadowOffset: { width: 0, height: 6 },
    elevation: 12,
  },
  fabPressed: { backgroundColor: theme.primaryPressed },
  modalScreen: { flex: 1, backgroundColor: theme.background, direction: "rtl" },
  modalHeader: {
    paddingTop: Platform.OS === "ios" ? 56 : 24,
    paddingHorizontal: 20,
    paddingBottom: 12,
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    borderBottomWidth: 1,
    borderBottomColor: theme.border,
    backgroundColor: theme.surface,
    direction: "rtl",
  },
  modalTitle: {
    flexGrow: 1,
    flexShrink: 1,
    minWidth: 0,
    color: theme.text,
    fontSize: 20,
    fontWeight: "700",
    writingDirection: "rtl",
    textAlign: "right",
  },
  modalCloseHit: {
    flexShrink: 0,
    width: 40,
    height: 40,
    borderRadius: 12,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: theme.surfaceMuted,
  },
  modalBody: {
    padding: 20,
    paddingBottom: 40,
    gap: 4,
    direction: "rtl",
  },
  field: { marginBottom: 14, gap: 8 },
  fieldLabel: {
    color: theme.text,
    fontSize: 14,
    fontWeight: "600",
    lineHeight: 22,
    writingDirection: "rtl",
    textAlign: "right",
  },
  input: {
    height: 52,
    borderWidth: 1,
    borderColor: theme.border,
    borderRadius: 12,
    backgroundColor: theme.surface,
    paddingHorizontal: 14,
    color: theme.text,
    fontSize: 16,
    textAlignVertical: "center",
  },
  inputInvalid: {
    borderColor: theme.dangerFg,
  },
  fieldError: {
    color: theme.dangerFg,
    fontSize: 13,
    fontWeight: "600",
    writingDirection: "rtl",
    textAlign: "right",
  },
  ltrInput: { writingDirection: "ltr" },
  textarea: {
    height: 110,
    minHeight: 110,
    paddingTop: 12,
    textAlignVertical: "top",
  },
  hint: {
    color: theme.muted,
    fontSize: 12,
    writingDirection: "rtl",
    textAlign: "right",
  },
  matchedBox: { gap: 4, marginTop: 4 },
  attachLink: {
    color: theme.primary,
    fontSize: 13,
    fontWeight: "700",
    writingDirection: "rtl",
    textAlign: "right",
    marginTop: 4,
  },
  attachBox: {
    marginTop: 8,
    gap: 8,
    borderWidth: 1,
    borderColor: theme.border,
    borderRadius: 12,
    backgroundColor: theme.surface,
    padding: 10,
  },
  attachSearch: { minHeight: 44 },
  attachHit: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    paddingVertical: 8,
    paddingHorizontal: 4,
  },
  attachAvatar: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: theme.warmBg,
    alignItems: "center",
    justifyContent: "center",
  },
  attachAvatarText: {
    color: theme.primary,
    fontWeight: "800",
    fontSize: 13,
  },
  attachHitBody: { flex: 1, gap: 2 },
  attachHitName: {
    color: theme.text,
    fontSize: 15,
    fontWeight: "700",
    writingDirection: "rtl",
    textAlign: "right",
  },
  attachHitPhone: {
    color: theme.muted,
    fontSize: 13,
    writingDirection: "ltr",
    textAlign: "left",
  },
  attachHitPhoneExtra: {
    color: theme.muted,
    fontSize: 12,
    writingDirection: "ltr",
    textAlign: "left",
    opacity: 0.85,
  },
  attachHitAddress: {
    color: theme.muted,
    fontSize: 12,
    writingDirection: "rtl",
    textAlign: "right",
    marginTop: 2,
  },
  addressPickList: { gap: 8 },
  addressPick: {
    borderWidth: 1,
    borderColor: theme.border,
    borderRadius: 12,
    backgroundColor: theme.surface,
    paddingHorizontal: 12,
    paddingVertical: 10,
    gap: 4,
  },
  addressPickOn: {
    borderColor: theme.primary,
    backgroundColor: theme.warmBg,
  },
  addressPickTitle: {
    color: theme.text,
    fontSize: 14,
    fontWeight: "700",
    writingDirection: "rtl",
    textAlign: "right",
  },
  addressPickLine: {
    color: theme.muted,
    fontSize: 12,
    writingDirection: "rtl",
    textAlign: "right",
  },
  kindRow: { flexDirection: "row", gap: 8 },
  kindChip: {
    flex: 1,
    height: 44,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: theme.border,
    backgroundColor: theme.surface,
    alignItems: "center",
    justifyContent: "center",
  },
  kindChipOn: {
    backgroundColor: theme.warmBg,
    borderColor: theme.primary,
  },
  kindChipText: {
    color: theme.muted,
    fontWeight: "700",
    writingDirection: "rtl",
    textAlign: "right",
  },
  kindChipTextOn: { color: theme.primary },
  feePreview: {
    marginBottom: 10,
    color: theme.primary,
    fontWeight: "700",
    writingDirection: "rtl",
    textAlign: "right",
  },
  submit: {
    marginTop: 8,
    height: 52,
    borderRadius: 14,
    backgroundColor: theme.primaryButton,
    alignItems: "center",
    justifyContent: "center",
  },
  whatsappSubmit: {
    marginTop: 8,
    minHeight: 52,
    borderRadius: 14,
    backgroundColor: theme.whatsapp,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    paddingHorizontal: 16,
  },
  submitBusy: { opacity: 0.7 },
  submitText: {
    color: theme.onPrimary,
    fontSize: 16,
    fontWeight: "700",
    textAlign: "center",
    textAlignVertical: "center",
    lineHeight: 22,
  },
}));
