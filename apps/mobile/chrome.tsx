import {
  ORDER_STATUS_LABELS,
  ROLE_NAMES,
  type CaptainFineView,
  type CaptainWorkReport,
  type CustomerAddressView,
  type CustomerDetail,
  type CustomerListFilter,
  type CustomerListItem,
  type CustomerOrderHistoryItem,
  type OrderDetail,
  type OrderStatus,
  type OrderTimelineEntry,
  type PageMeta,
} from "@delivery/shared";
import { Ionicons } from "@expo/vector-icons";
import { ManualUpdateModal } from "./app-update";
import Constants from "expo-constants";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import {
  ActivityIndicator,
  BackHandler,
  Dimensions,
  FlatList,
  Image,
  Keyboard,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Switch,
  View,
  type KeyboardEvent,
} from "react-native";
import * as Clipboard from "expo-clipboard";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { apiFetch } from "./api";
import logoMark from "./assets/logo1.png";
import { ButtonSpinner, ScreenPlaceholder } from "./loading";
import { CaptainMapPage } from "./captain-map";
import { StoresPage } from "./stores";
import { MapPickModal } from "./map-pick";
import {
  formatPoint,
  resolveLocationText,
  type GeoPoint,
} from "./parse-location";
import { RtlHost } from "./rtl";
import type { Session } from "./session";
import { ThemePreferenceControl } from "./theme-control";
import { createStyles, useTheme } from "./theme";
import { Text, TextInput } from "./typography";

type AddressDraft = {
  label: string;
  areaLabel: string;
  addressLine: string;
  isDefault: boolean;
  point: { latitude: number; longitude: number } | null;
  locationLink: string;
};

const emptyAddressDraft = (): AddressDraft => ({
  label: "",
  areaLabel: "",
  addressLine: "",
  isDefault: false,
  point: null,
  locationLink: "",
});

function draftFromAddress(row: CustomerAddressView): AddressDraft {
  return {
    label: row.label ?? "",
    areaLabel: row.areaLabel ?? "",
    addressLine: row.addressLine ?? "",
    isDefault: row.isDefault,
    point:
      row.latitude !== null && row.longitude !== null
        ? { latitude: row.latitude, longitude: row.longitude }
        : null,
    locationLink: "",
  };
}

type ChromeScreen =
  | "main"
  | "profile"
  | "reports"
  | "history"
  | "customers"
  | "stores"
  | "map";

const CAPTAIN_HISTORY_STATUSES =
  "ASSIGNED,PICKING_UP,PICKED_UP,ON_THE_WAY,DELIVERED,COMPLETED,CANCELLED";
const CAPTAIN_HISTORY_PAGE_SIZE = 20;

/** Base space for the floating dock; safe-area inset is added at runtime. */
const DOCK_CLEARANCE_BASE = 120;

type ChromeBackHandler = () => boolean;

type ChromeNavValue = {
  exitChromeScreen: () => void;
  chromeScreen: ChromeScreen;
  /** Return true if the nested screen consumed the back action. */
  registerBackHandler: (handler: ChromeBackHandler | null) => void;
};

const ChromeNavContext = createContext<ChromeNavValue>({
  exitChromeScreen: () => undefined,
  chromeScreen: "main",
  registerBackHandler: () => undefined,
});

export function useChromeNav(): ChromeNavValue {
  return useContext(ChromeNavContext);
}

function ModalCloseButton({ onPress }: { onPress: () => void }) {
  const theme = useTheme();
  const styles = useStyles();
  return (
    <Pressable
      style={({ pressed }) => [
        styles.modalCloseHit,
        pressed ? styles.pressed : null,
      ]}
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel="إغلاق"
      hitSlop={8}
    >
      <Ionicons name="close" size={24} color={theme.text} />
    </Pressable>
  );
}

const MONTH_LABELS = [
  "يناير",
  "فبراير",
  "مارس",
  "أبريل",
  "مايو",
  "يونيو",
  "يوليو",
  "أغسطس",
  "سبتمبر",
  "أكتوبر",
  "نوفمبر",
  "ديسمبر",
] as const;

export const TOP_BAR_HEIGHT = 56;

const APP_VERSION =
  Constants.expoConfig?.version ??
  Constants.nativeAppVersion ??
  "0.1.0";

export type DutySwitchProps = {
  available: boolean;
  statusLabel: string;
  pending?: boolean;
  disabled?: boolean;
  error?: string;
  onToggle: (nextAvailable: boolean) => void;
};

export function AppChrome({
  session,
  onLogout,
  onSession,
  children,
  duty,
}: {
  session: Session;
  onLogout: () => void;
  onSession: (session: Session) => void;
  children: ReactNode;
  duty?: DutySwitchProps | null;
}) {
  const theme = useTheme();
  const styles = useStyles();
  const insets = useSafeAreaInsets();
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [screen, setScreen] = useState<ChromeScreen>("main");
  const [exitConfirm, setExitConfirm] = useState(false);
  const [logoutConfirm, setLogoutConfirm] = useState(false);
  const nestedBackRef = useRef<ChromeBackHandler | null>(null);
  const topPad = Math.max(insets.top, 8);
  const barHeight = TOP_BAR_HEIGHT + topPad;

  const exitChromeScreen = useCallback(() => setScreen("main"), []);
  const registerBackHandler = useCallback((handler: ChromeBackHandler | null) => {
    nestedBackRef.current = handler;
  }, []);

  const chromeNav = useMemo<ChromeNavValue>(
    () => ({
      chromeScreen: screen,
      exitChromeScreen,
      registerBackHandler,
    }),
    [screen, exitChromeScreen, registerBackHandler],
  );

  useEffect(() => {
    const sub = BackHandler.addEventListener("hardwareBackPress", () => {
      if (exitConfirm || logoutConfirm) {
        setExitConfirm(false);
        setLogoutConfirm(false);
        return true;
      }
      if (sidebarOpen) {
        setSidebarOpen(false);
        return true;
      }
      if (nestedBackRef.current?.()) {
        return true;
      }
      if (screen !== "main") {
        setScreen("main");
        return true;
      }
      setExitConfirm(true);
      return true;
    });
    return () => sub.remove();
  }, [screen, sidebarOpen, exitConfirm, logoutConfirm]);

  return (
    <ChromeNavContext.Provider value={chromeNav}>
      <View style={styles.root}>
        <View
          style={[
            styles.topBarWrap,
            { paddingTop: topPad, height: barHeight },
          ]}
          pointerEvents="box-none"
        >
          <View style={styles.topBar}>
            <Pressable
              style={({ pressed }) => [
                styles.menuButton,
                pressed ? styles.pressed : null,
              ]}
              onPress={() => setSidebarOpen(true)}
              accessibilityRole="button"
              accessibilityLabel="فتح القائمة"
            >
              <Ionicons name="menu" size={24} color={theme.text} />
            </Pressable>
            <Image
              source={logoMark}
              style={styles.logo}
              accessibilityLabel="DELIVERY BRO"
            />
          </View>
        </View>

        <View style={[styles.body, { paddingTop: barHeight }]}>
          <View style={styles.bodyInner}>
            <View
              style={styles.mainLayer}
              pointerEvents={screen === "main" ? "auto" : "box-none"}
            >
              {children}
            </View>
            {screen !== "main" ? (
              <View
                style={[
                  styles.chromeOverlay,
                  {
                    bottom:
                      DOCK_CLEARANCE_BASE + Math.max(insets.bottom, 0),
                  },
                ]}
                pointerEvents="auto"
              >
                {screen === "profile" ? (
                  <ProfilePage session={session} onSession={onSession} />
                ) : null}
                {screen === "reports" ? (
                  <WorkReportsPage session={session} onSession={onSession} />
                ) : null}
                {screen === "history" ? (
                  <CaptainOrderHistoryPage
                    session={session}
                    onSession={onSession}
                  />
                ) : null}
                {screen === "customers" ? (
                  <CustomersPage session={session} onSession={onSession} />
                ) : null}
                {screen === "stores" ? (
                  <StoresPage
                    session={session}
                    onSession={onSession}
                    registerBackHandler={registerBackHandler}
                  />
                ) : null}
                {screen === "map" ? (
                  <CaptainMapPage session={session} onSession={onSession} />
                ) : null}
              </View>
            ) : null}
          </View>
        </View>

        <Sidebar
          visible={sidebarOpen}
          bottomInset={insets.bottom}
          duty={duty}
          canCustomers={session.user.permissions.includes("customers.read")}
          canStores={session.user.permissions.includes("stores.read")}
          onClose={() => setSidebarOpen(false)}
          onOpenProfile={() => {
            setSidebarOpen(false);
            setScreen("profile");
          }}
          onOpenReports={
            duty
              ? () => {
                  setSidebarOpen(false);
                  setScreen("reports");
                }
              : undefined
          }
          onOpenHistory={
            duty
              ? () => {
                  setSidebarOpen(false);
                  setScreen("history");
                }
              : undefined
          }
          onOpenCustomers={
            session.user.permissions.includes("customers.read")
              ? () => {
                  setSidebarOpen(false);
                  setScreen("customers");
                }
              : undefined
          }
          onOpenStores={
            session.user.permissions.includes("stores.read")
              ? () => {
                  setSidebarOpen(false);
                  setScreen("stores");
                }
              : undefined
          }
          onOpenMap={
            session.user.permissions.includes("dispatch.read")
              ? () => {
                  setSidebarOpen(false);
                  setScreen("map");
                }
              : undefined
          }
          onLogout={() => {
            setSidebarOpen(false);
            setLogoutConfirm(true);
          }}
        />

        <Modal
          visible={exitConfirm}
          transparent
          animationType="fade"
          onRequestClose={() => setExitConfirm(false)}
        >
          <RtlHost style={styles.confirmScrim}>
            <View style={styles.confirmCard}>
              <Text style={styles.confirmTitle}>إغلاق التطبيق؟</Text>
              <Text style={styles.confirmMessage}>
                هل تريد الخروج من التطبيق الآن؟
              </Text>
              <View style={styles.confirmActions}>
                <Pressable
                  style={styles.confirmDanger}
                  onPress={() => {
                    setExitConfirm(false);
                    if (Platform.OS !== "web") {
                      BackHandler.exitApp();
                    }
                  }}
                  accessibilityRole="button"
                >
                  <Text style={styles.confirmDangerText}>إغلاق</Text>
                </Pressable>
                <Pressable
                  style={styles.confirmQuiet}
                  onPress={() => setExitConfirm(false)}
                  accessibilityRole="button"
                >
                  <Text style={styles.confirmQuietText}>البقاء</Text>
                </Pressable>
              </View>
            </View>
          </RtlHost>
        </Modal>

        <Modal
          visible={logoutConfirm}
          transparent
          animationType="fade"
          onRequestClose={() => setLogoutConfirm(false)}
        >
          <RtlHost style={styles.confirmScrim}>
            <View style={styles.confirmCard}>
              <Text style={styles.confirmTitle}>تسجيل الخروج؟</Text>
              <Text style={styles.confirmMessage}>
                سيتم إنهاء جلستك على هذا الجهاز.
              </Text>
              <View style={styles.confirmActions}>
                <Pressable
                  style={styles.confirmDanger}
                  onPress={() => {
                    setLogoutConfirm(false);
                    onLogout();
                  }}
                  accessibilityRole="button"
                >
                  <Text style={styles.confirmDangerText}>خروج</Text>
                </Pressable>
                <Pressable
                  style={styles.confirmQuiet}
                  onPress={() => setLogoutConfirm(false)}
                  accessibilityRole="button"
                >
                  <Text style={styles.confirmQuietText}>إلغاء</Text>
                </Pressable>
              </View>
            </View>
          </RtlHost>
        </Modal>
      </View>
    </ChromeNavContext.Provider>
  );
}

function messageOf(body: unknown, fallback: string): string {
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
  return fallback;
}

function ProfilePage({
  session,
  onSession,
}: {
  session: Session;
  onSession: (session: Session) => void;
}) {
  const theme = useTheme();
  const styles = useStyles();
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [error, setError] = useState("");
  const [done, setDone] = useState(false);
  const [pending, setPending] = useState(false);
  const [keyboardInset, setKeyboardInset] = useState(0);
  const scrollRef = useRef<ScrollView>(null);
  const scrollY = useRef(0);
  const keyboardTop = useRef(Dimensions.get("window").height);
  const windowBeforeKeyboard = useRef(Dimensions.get("window").height);
  const focusedField = useRef<View | null>(null);

  function lift() {
    focusedField.current?.measureInWindow((_x, y, _w, height) => {
      const overlap = y + height + 24 - keyboardTop.current;
      if (overlap > 0) {
        scrollRef.current?.scrollTo({
          y: scrollY.current + overlap,
          animated: true,
        });
      }
    });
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
      requestAnimationFrame(lift);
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

  async function submitPassword() {
    setError("");
    setDone(false);
    if (!currentPassword.trim()) {
      setError("أدخل كلمة المرور الحالية");
      return;
    }
    if (newPassword.length < 8) {
      setError("كلمة المرور الجديدة من 8 أحرف على الأقل");
      return;
    }
    if (newPassword !== confirmPassword) {
      setError("تأكيد كلمة المرور غير مطابق");
      return;
    }
    setPending(true);
    const response = await apiFetch(
      session,
      "/auth/password",
      {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ currentPassword, newPassword }),
      },
      onSession,
    );
    setPending(false);
    if (response?.status === 204) {
      setCurrentPassword("");
      setNewPassword("");
      setConfirmPassword("");
      setDone(true);
      return;
    }
    const body: unknown = await response?.json().catch(() => null);
    setError(messageOf(body, "تعذر تغيير كلمة المرور"));
  }

  return (
    <KeyboardAvoidingView
      style={styles.profileFlex}
      behavior={Platform.OS === "ios" ? "padding" : undefined}
    >
      <ScrollView
        ref={scrollRef}
        contentContainerStyle={[
          styles.profilePage,
          keyboardInset > 0 ? { paddingBottom: keyboardInset + 32 } : null,
        ]}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
        scrollEventThrottle={16}
        onScroll={(event) => {
          scrollY.current = event.nativeEvent.contentOffset.y;
        }}
      >
        <Text style={styles.pageTitle}>الملف الشخصي</Text>

        <View style={styles.profileHero}>
          <View style={styles.profileAvatar}>
            <Ionicons name="person" size={32} color={theme.primary} />
          </View>
          <Text style={styles.profileHeroName}>{session.user.displayName}</Text>
          <Text style={styles.profileHeroRoles}>
            {session.user.roles.map((role) => ROLE_NAMES[role]).join("، ")}
          </Text>
        </View>

        <View style={styles.profileFields}>
          <View style={styles.profileField}>
            <Text style={styles.fieldLabel}>الاسم</Text>
            <Text style={styles.fieldValue}>{session.user.displayName}</Text>
          </View>
          <View style={styles.profileField}>
            <Text style={styles.fieldLabel}>اسم المستخدم</Text>
            <Text style={[styles.fieldValue, styles.ltrValue]}>
              {session.user.username}
            </Text>
          </View>
          <View style={styles.profileField}>
            <Text style={styles.fieldLabel}>الدور</Text>
            <Text style={styles.fieldValue}>
              {session.user.roles.map((role) => ROLE_NAMES[role]).join("، ")}
            </Text>
          </View>
        </View>

        <Text style={styles.sectionTitle}>تغيير كلمة المرور</Text>
        <View style={styles.passwordCard}>
          <PasswordField
            label="كلمة المرور الحالية"
            value={currentPassword}
            onChangeText={setCurrentPassword}
            editable={!pending}
            onFocusField={(node) => {
              focusedField.current = node;
              requestAnimationFrame(lift);
            }}
            accessibilityLabel="كلمة المرور الحالية"
            current
          />
          <PasswordField
            label="كلمة المرور الجديدة"
            value={newPassword}
            onChangeText={setNewPassword}
            editable={!pending}
            onFocusField={(node) => {
              focusedField.current = node;
              requestAnimationFrame(lift);
            }}
            accessibilityLabel="كلمة المرور الجديدة"
          />
          <PasswordField
            label="تأكيد كلمة المرور"
            value={confirmPassword}
            onChangeText={setConfirmPassword}
            editable={!pending}
            onFocusField={(node) => {
              focusedField.current = node;
              requestAnimationFrame(lift);
            }}
            accessibilityLabel="تأكيد كلمة المرور"
          />
          {error.length > 0 ? (
            <Text style={styles.passwordError} accessibilityRole="alert">
              {error}
            </Text>
          ) : null}
          {done ? (
            <Text style={styles.passwordDone}>تم تغيير كلمة المرور</Text>
          ) : null}
          <Pressable
            style={({ pressed }) => [
              styles.passwordButton,
              pressed && !pending ? styles.pressed : null,
              pending ? styles.passwordButtonBusy : null,
            ]}
            disabled={pending}
            onPress={() => void submitPassword()}
            accessibilityRole="button"
            accessibilityState={{ busy: pending, disabled: pending }}
          >
            {pending ? (
              <ActivityIndicator color={theme.onPrimary} />
            ) : (
              <Text style={styles.passwordButtonText}>حفظ كلمة المرور</Text>
            )}
          </Pressable>
        </View>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

function PasswordField({
  label,
  value,
  onChangeText,
  editable,
  onFocusField,
  accessibilityLabel,
  current = false,
}: {
  label: string;
  value: string;
  onChangeText: (value: string) => void;
  editable: boolean;
  onFocusField: (node: View) => void;
  accessibilityLabel: string;
  current?: boolean;
}) {
  const styles = useStyles();
  const wrapRef = useRef<View>(null);
  return (
    <View ref={wrapRef} collapsable={false} style={styles.passwordField}>
      <Text style={styles.fieldLabel}>{label}</Text>
      <TextInput
        style={styles.passwordInput}
        value={value}
        onChangeText={onChangeText}
        secureTextEntry
        autoComplete={current ? "password" : "password-new"}
        textContentType={current ? "password" : "newPassword"}
        editable={editable}
        onFocus={() => {
          if (wrapRef.current) {
            onFocusField(wrapRef.current);
          }
        }}
        accessibilityLabel={accessibilityLabel}
      />
    </View>
  );
}

function formatCustomerDate(iso: string | null | undefined): string {
  if (!iso) {
    return "—";
  }
  const value = new Date(iso);
  if (Number.isNaN(value.getTime())) {
    return "—";
  }
  return value.toLocaleDateString("ar-SY", {
    year: "numeric",
    month: "short",
    day: "numeric",
  });
}

function formatCustomerDateTime(iso: string | null | undefined): string {
  if (!iso) {
    return "—";
  }
  const value = new Date(iso);
  if (Number.isNaN(value.getTime())) {
    return "—";
  }
  return value.toLocaleString("ar-SY", {
    year: "numeric",
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

const TIMELINE_EVENT_LABELS: Partial<Record<OrderStatus, string>> = {
  AVAILABLE: "إتاحة الطلب للكباتن",
  ASSIGNED: "استلام الكابتن للطلب",
  PICKING_UP: "بدء جلب المشتريات",
  PICKED_UP: "إكمال الشراء",
  ON_THE_WAY: "الانطلاق لتسليم الزبون",
  DELIVERED: "تسليم الطلب للزبون",
  COMPLETED: "اكتمال الطلب والتحصيل",
  CANCELLED: "إلغاء الطلب",
};

function timelineEventLabel(entry: OrderTimelineEntry): string {
  return TIMELINE_EVENT_LABELS[entry.toStatus] ?? ORDER_STATUS_LABELS[entry.toStatus];
}

function CustomersPage({
  session,
  onSession,
}: {
  session: Session;
  onSession: (session: Session) => void;
}) {
  const theme = useTheme();
  const styles = useStyles();
  const { registerBackHandler } = useChromeNav();
  const canManage = session.user.permissions.includes("customers.manage");
  const [q, setQ] = useState("");
  const [filter, setFilter] = useState<CustomerListFilter>("all");
  const [items, setItems] = useState<CustomerListItem[]>([]);
  const [page, setPage] = useState<PageMeta | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [selected, setSelected] = useState<CustomerDetail | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [orders, setOrders] = useState<CustomerOrderHistoryItem[]>([]);
  const [ordersPage, setOrdersPage] = useState<PageMeta | null>(null);
  const [ordersLoading, setOrdersLoading] = useState(false);
  const [ordersError, setOrdersError] = useState("");
  const [viewingOrder, setViewingOrder] = useState<OrderDetail | null>(null);
  const [viewingLoading, setViewingLoading] = useState(false);
  const [viewingError, setViewingError] = useState("");
  const [editing, setEditing] = useState<CustomerAddressView | "new" | null>(
    null,
  );
  const [deleting, setDeleting] = useState<CustomerAddressView | null>(null);
  const [draft, setDraft] = useState<AddressDraft>(emptyAddressDraft);
  const [addressPending, setAddressPending] = useState(false);
  const [addressError, setAddressError] = useState("");
  const [mapOpen, setMapOpen] = useState(false);
  const [locationBusy, setLocationBusy] = useState(false);
  const [locationHint, setLocationHint] = useState("");
  const insets = useSafeAreaInsets();

  async function applyLocationPaste(raw: string) {
    const text = raw.trim();
    if (!text) {
      setLocationHint("لا يوجد نص في الحافظة");
      return;
    }
    setLocationBusy(true);
    setLocationHint("");
    setDraft((current) => ({ ...current, locationLink: text }));
    const point = await resolveLocationText(text);
    setLocationBusy(false);
    if (!point) {
      setLocationHint(
        "تعذر قراءة الموقع من النص. انسخ رابط الموقع من واتساب (اضغط مطولاً على الرسالة ← نسخ) ثم الصق هنا.",
      );
      return;
    }
    setDraft((current) => ({
      ...current,
      locationLink: text,
      point,
    }));
    setLocationHint("تم التقاط الموقع من الرابط");
  }

  function setLocationFromPoint(point: GeoPoint) {
    setDraft((current) => ({
      ...current,
      point,
      locationLink: `https://maps.google.com/?q=${point.latitude},${point.longitude}`,
    }));
    setLocationHint("تم تحديد الموقع على الخريطة");
  }

  useEffect(() => {
    registerBackHandler(() => {
      if (mapOpen) {
        setMapOpen(false);
        return true;
      }
      if (editing !== null) {
        setEditing(null);
        return true;
      }
      if (deleting !== null) {
        setDeleting(null);
        return true;
      }
      if (viewingOrder || viewingLoading) {
        setViewingOrder(null);
        setViewingError("");
        setViewingLoading(false);
        return true;
      }
      if (selected) {
        setSelected(null);
        setOrders([]);
        setOrdersPage(null);
        setOrdersError("");
        setViewingOrder(null);
        setViewingError("");
        return true;
      }
      return false;
    });
    return () => registerBackHandler(null);
  }, [
    registerBackHandler,
    mapOpen,
    editing,
    deleting,
    viewingOrder,
    viewingLoading,
    selected,
  ]);

  useEffect(() => {
    let active = true;
    setLoading(true);
    const query = q.trim() ? `&q=${encodeURIComponent(q.trim())}` : "";
    void apiFetch(
      session,
      `/customers?page=1&pageSize=50&filter=${filter}${query}`,
      { method: "GET" },
      onSession,
    ).then(async (response) => {
      if (!active) {
        return;
      }
      if (!response?.ok) {
        setItems([]);
        setError(messageOf(await response?.json().catch(() => null), "تعذر تحميل الزبائن"));
        setLoading(false);
        return;
      }
      const body: unknown = await response.json();
      if (
        body &&
        typeof body === "object" &&
        "customers" in body &&
        Array.isArray(body.customers)
      ) {
        setItems(body.customers as CustomerListItem[]);
        setPage(
          "page" in body && body.page && typeof body.page === "object"
            ? (body.page as PageMeta)
            : null,
        );
        setError("");
      }
      setLoading(false);
    });
    return () => {
      active = false;
    };
  }, [session, onSession, q, filter]);

  function applyCustomerBody(body: unknown): boolean {
    if (
      body &&
      typeof body === "object" &&
      "customer" in body &&
      body.customer &&
      typeof body.customer === "object"
    ) {
      setSelected(body.customer as CustomerDetail);
      return true;
    }
    return false;
  }

  async function loadCustomerOrders(customerId: string) {
    setOrdersLoading(true);
    setOrdersError("");
    const response = await apiFetch(
      session,
      `/customers/${customerId}/orders?page=1&pageSize=30`,
      { method: "GET" },
      onSession,
    );
    if (!response?.ok) {
      setOrders([]);
      setOrdersPage(null);
      setOrdersError(
        messageOf(
          await response?.json().catch(() => null),
          "تعذر تحميل سجل الطلبات",
        ),
      );
      setOrdersLoading(false);
      return;
    }
    const body: unknown = await response.json();
    if (
      body &&
      typeof body === "object" &&
      "orders" in body &&
      Array.isArray(body.orders)
    ) {
      setOrders(body.orders as CustomerOrderHistoryItem[]);
      setOrdersPage(
        "page" in body && body.page && typeof body.page === "object"
          ? (body.page as PageMeta)
          : null,
      );
    } else {
      setOrders([]);
      setOrdersPage(null);
    }
    setOrdersLoading(false);
  }

  async function openOrderDetail(orderId: string) {
    setViewingLoading(true);
    setViewingError("");
    setViewingOrder(null);
    const response = await apiFetch(
      session,
      `/orders/${orderId}`,
      { method: "GET" },
      onSession,
    );
    if (!response?.ok) {
      setViewingError(
        messageOf(
          await response?.json().catch(() => null),
          "تعذر فتح تفاصيل الطلب",
        ),
      );
      setViewingLoading(false);
      return;
    }
    const body: unknown = await response.json().catch(() => null);
    if (
      body &&
      typeof body === "object" &&
      "order" in body &&
      body.order &&
      typeof body.order === "object"
    ) {
      setViewingOrder(body.order as OrderDetail);
    } else {
      setViewingError("تعذر قراءة تفاصيل الطلب");
    }
    setViewingLoading(false);
  }

  async function openCustomer(id: string) {
    setDetailLoading(true);
    setError("");
    setOrders([]);
    setOrdersPage(null);
    setOrdersError("");
    setViewingOrder(null);
    setViewingError("");
    const response = await apiFetch(
      session,
      `/customers/${id}`,
      { method: "GET" },
      onSession,
    );
    if (!response?.ok) {
      setError(
        messageOf(await response?.json().catch(() => null), "تعذر فتح الزبون"),
      );
      setDetailLoading(false);
      return;
    }
    const body: unknown = await response.json();
    applyCustomerBody(body);
    setDetailLoading(false);
    void loadCustomerOrders(id);
  }

  function openNewAddress() {
    setDraft({
      ...emptyAddressDraft(),
      isDefault: (selected?.addresses.length ?? 0) === 0,
      label: "المنزل",
    });
    setAddressError("");
    setLocationHint("");
    setEditing("new");
  }

  function openEditAddress(row: CustomerAddressView) {
    setDraft(draftFromAddress(row));
    setAddressError("");
    setLocationHint("");
    setEditing(row);
  }

  async function saveAddress() {
    if (!selected || !canManage || !editing) {
      return;
    }
    if (
      !draft.label.trim() &&
      !draft.areaLabel.trim() &&
      !draft.addressLine.trim()
    ) {
      setAddressError("أدخل تفاصيل العنوان");
      return;
    }
    setAddressPending(true);
    setAddressError("");
    const fromLink = draft.locationLink.trim()
      ? await resolveLocationText(draft.locationLink)
      : null;
    const point = fromLink ?? draft.point;
    const payload = {
      label: draft.label.trim() || null,
      areaLabel: draft.areaLabel.trim() || null,
      addressLine: draft.addressLine.trim() || null,
      latitude: point?.latitude ?? null,
      longitude: point?.longitude ?? null,
      isDefault: draft.isDefault,
    };
    const response = await apiFetch(
      session,
      editing === "new"
        ? `/customers/${selected.id}/addresses`
        : `/customers/${selected.id}/addresses/${editing.id}`,
      {
        method: editing === "new" ? "POST" : "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(payload),
      },
      onSession,
    );
    if (!response?.ok) {
      setAddressError(
        messageOf(
          await response?.json().catch(() => null),
          editing === "new" ? "تعذر إضافة العنوان" : "تعذر حفظ العنوان",
        ),
      );
      setAddressPending(false);
      return;
    }
    const body: unknown = await response.json().catch(() => null);
    applyCustomerBody(body);
    setEditing(null);
    setAddressPending(false);
  }

  async function confirmRemoveAddress() {
    if (!selected || !canManage || !deleting) {
      return;
    }
    setAddressPending(true);
    setAddressError("");
    const response = await apiFetch(
      session,
      `/customers/${selected.id}/addresses/${deleting.id}`,
      { method: "DELETE" },
      onSession,
    );
    if (!response?.ok) {
      setAddressError(
        messageOf(await response?.json().catch(() => null), "تعذر حذف العنوان"),
      );
      setAddressPending(false);
      return;
    }
    const body: unknown = await response.json().catch(() => null);
    applyCustomerBody(body);
    setDeleting(null);
    setAddressPending(false);
  }

  return (
    <>
      <ScrollView contentContainerStyle={styles.profilePage}>
        {selected ? (
          <>
            <View style={styles.customerHeader}>
              <Text style={styles.pageTitle}>
                {selected.name?.trim() || "زبون"}
              </Text>
              <Pressable
                style={({ pressed }) => [
                  styles.listChip,
                  pressed ? styles.pressed : null,
                ]}
                onPress={() => {
                  setSelected(null);
                  setOrders([]);
                  setOrdersPage(null);
                  setOrdersError("");
                }}
                accessibilityRole="button"
                accessibilityLabel="كل الزبائن"
              >
                <Text style={styles.listChipText}>كل الزبائن</Text>
              </Pressable>
            </View>
            <Text style={styles.reportIntro}>
              {selected.orderCount} طلبات
            </Text>
            {canManage ? (
              <Pressable
                style={({ pressed }) => [
                  styles.addressAddBtn,
                  pressed ? styles.pressed : null,
                ]}
                onPress={openNewAddress}
                accessibilityRole="button"
              >
                <Ionicons name="add" size={18} color={theme.primary} />
                <Text style={styles.addressAddText}>عنوان جديد</Text>
              </Pressable>
            ) : null}
            {detailLoading ? (
              <ScreenPlaceholder lines={3} label="جاري التحديث…" />
            ) : (
              <View style={styles.reportGrid}>
                <Text style={styles.sectionHeading}>أرقام الهاتف</Text>
                {(selected.phones ?? []).length === 0 ? (
                  <Text style={styles.reportIntro}>
                    <Text style={{ writingDirection: "ltr" }}>
                      {selected.phone || "—"}
                    </Text>
                  </Text>
                ) : (
                  (selected.phones ?? []).map((phone) => (
                    <View key={phone.id} style={styles.reportCard}>
                      <Text style={styles.reportLabel}>
                        {phone.label || "هاتف"}
                        {phone.isPrimary ? " · أساسي" : " · إضافي"}
                      </Text>
                      <Text
                        style={[
                          styles.reportValue,
                          { writingDirection: "ltr" },
                        ]}
                      >
                        {phone.phone}
                      </Text>
                    </View>
                  ))
                )}
                <Text style={styles.sectionHeading}>العناوين</Text>
                {selected.addresses.length === 0 ? (
                  <Text style={styles.reportIntro}>لا عناوين محفوظة</Text>
                ) : (
                  selected.addresses.map((address) => (
                    <View
                      key={address.id}
                      style={[styles.reportCard, styles.reportCardFull]}
                    >
                      <Text style={styles.reportLabel}>
                        {address.label || "عنوان"}
                        {address.isDefault ? " · افتراضي" : ""}
                      </Text>
                      <Text style={styles.addressCardValue}>
                        {[address.areaLabel, address.addressLine]
                          .filter(Boolean)
                          .join(" — ") || "—"}
                      </Text>
                      {address.latitude !== null &&
                      address.longitude !== null ? (
                        <Text
                          style={[
                            styles.reportLabel,
                            { writingDirection: "ltr", textAlign: "left" },
                          ]}
                        >
                          {formatPoint({
                            latitude: address.latitude,
                            longitude: address.longitude,
                          })}
                        </Text>
                      ) : null}
                      {canManage ? (
                        <View style={styles.addressActions}>
                          <Pressable
                            style={({ pressed }) => [
                              styles.addressActionBtn,
                              styles.addressActionEditBtn,
                              pressed ? styles.pressed : null,
                            ]}
                            onPress={() => openEditAddress(address)}
                            accessibilityRole="button"
                            accessibilityLabel="تعديل العنوان"
                          >
                            <Ionicons
                              name="create-outline"
                              size={18}
                              color={theme.primary}
                            />
                            <Text style={styles.addressActionEdit}>تعديل</Text>
                          </Pressable>
                          <Pressable
                            style={({ pressed }) => [
                              styles.addressActionBtn,
                              styles.addressActionDeleteBtn,
                              pressed ? styles.pressed : null,
                            ]}
                            onPress={() => {
                              setAddressError("");
                              setDeleting(address);
                            }}
                            accessibilityRole="button"
                            accessibilityLabel="حذف العنوان"
                          >
                            <Ionicons
                              name="trash-outline"
                              size={18}
                              color={theme.dangerFg}
                            />
                            <Text style={styles.addressActionDelete}>حذف</Text>
                          </Pressable>
                        </View>
                      ) : null}
                    </View>
                  ))
                )}
                <Text style={styles.sectionHeading}>سجل الطلبات</Text>
                {ordersLoading ? (
                  <ScreenPlaceholder lines={3} label="جاري تحميل الطلبات…" />
                ) : ordersError.length > 0 ? (
                  <Text style={styles.dutyError} accessibilityRole="alert">
                    {ordersError}
                  </Text>
                ) : orders.length === 0 ? (
                  <Text style={styles.reportIntro}>لا طلبات لهذا الزبون</Text>
                ) : (
                  orders.map((order) => (
                    <Pressable
                      key={order.id}
                      style={({ pressed }) => [
                        styles.reportCard,
                        styles.reportCardFull,
                        styles.orderHistoryCard,
                        pressed ? styles.pressed : null,
                      ]}
                      onPress={() => void openOrderDetail(order.id)}
                      accessibilityRole="button"
                      accessibilityLabel={`تفاصيل الطلب ${order.code}`}
                    >
                      <View style={styles.orderHistoryHeader}>
                        <Text style={styles.orderHistoryStatus}>
                          {ORDER_STATUS_LABELS[order.status]}
                        </Text>
                        <Text style={styles.orderHistoryCode}>{order.code}</Text>
                      </View>
                      <Text style={styles.orderHistorySummary} numberOfLines={2}>
                        {order.purchaseSummary.trim() || "بدون مشتريات"}
                      </Text>
                      <Text style={styles.reportLabel}>
                        {formatCustomerDate(order.createdAt)}
                        {order.areaLabel ? ` · ${order.areaLabel}` : ""}
                      </Text>
                      {order.assignedCaptainName ? (
                        <Text style={styles.reportLabel}>
                          الكابتن: {order.assignedCaptainName}
                        </Text>
                      ) : null}
                      <View style={styles.orderHistoryFooter}>
                        {order.customerTotal ? (
                          <Text style={styles.orderHistoryTotal}>
                            {order.customerTotal} ل.س
                          </Text>
                        ) : (
                          <Text style={styles.reportLabel}>بدون إجمالي</Text>
                        )}
                        <Text style={styles.orderHistoryOpenHint}>
                          عرض التتبع
                        </Text>
                      </View>
                    </Pressable>
                  ))
                )}
                {ordersPage && ordersPage.pageCount > 1 ? (
                  <Text style={styles.reportIntro}>
                    الصفحة {ordersPage.page} من {ordersPage.pageCount}
                  </Text>
                ) : null}
              </View>
            )}
          </>
        ) : (
          <>
            <Text style={styles.pageTitle}>الزبائن</Text>
            <TextInput
              style={styles.passwordInput}
              value={q}
              onChangeText={setQ}
              placeholder="بحث بالاسم أو الهاتف"
              placeholderTextColor={theme.muted}
            />
            <View style={styles.customerFilterRow}>
              {(
                [
                  { key: "all", label: "الكل" },
                  { key: "top", label: "الأكثر طلباً" },
                  { key: "churned", label: "المنقطعون" },
                ] as const
              ).map((item) => {
                const on = filter === item.key;
                return (
                  <Pressable
                    key={item.key}
                    style={[
                      styles.customerFilterChip,
                      on ? styles.customerFilterChipOn : null,
                    ]}
                    onPress={() => setFilter(item.key)}
                    accessibilityRole="button"
                    accessibilityState={{ selected: on }}
                  >
                    <Text
                      style={[
                        styles.customerFilterText,
                        on ? styles.customerFilterTextOn : null,
                      ]}
                    >
                      {item.label}
                    </Text>
                  </Pressable>
                );
              })}
            </View>
            {filter === "churned" ? (
              <Text style={styles.reportIntro}>
                زبائن لديهم 10 طلبات فأكثر وآخر طلب منذ أسبوع أو أكثر
              </Text>
            ) : null}
            {loading ? (
              <ScreenPlaceholder lines={4} label="جاري تحميل الزبائن…" />
            ) : error.length > 0 ? (
              <Text style={styles.dutyError} accessibilityRole="alert">
                {error}
              </Text>
            ) : (
              <View style={styles.reportGrid}>
                {items.length === 0 ? (
                  <Text style={styles.reportIntro}>لا نتائج</Text>
                ) : (
                  items.map((row) => (
                    <Pressable
                      key={row.id}
                      style={({ pressed }) => [
                        styles.reportCard,
                        pressed ? styles.pressed : null,
                      ]}
                      onPress={() => void openCustomer(row.id)}
                      accessibilityRole="button"
                    >
                      <Text style={styles.reportLabel}>
                        {row.name?.trim() || "بدون اسم"}
                      </Text>
                      <Text style={styles.reportValue}>
                        {(row.phones?.length ? row.phones : [row.phone])
                          .filter(Boolean)
                          .join(" · ")}
                      </Text>
                      <Text style={styles.reportLabel}>
                        {row.addressCount} عناوين · {row.orderCount} طلبات
                      </Text>
                      <Text style={styles.reportLabel}>
                        آخر طلب: {formatCustomerDate(row.lastOrderAt)}
                      </Text>
                    </Pressable>
                  ))
                )}
                {page ? (
                  <Text style={styles.reportIntro}>
                    الصفحة {page.page} من {page.pageCount}
                  </Text>
                ) : null}
              </View>
            )}
          </>
        )}
        {error.length > 0 && selected ? (
          <Text style={styles.dutyError} accessibilityRole="alert">
            {error}
          </Text>
        ) : null}
      </ScrollView>

      <Modal
        visible={viewingOrder !== null || viewingLoading || viewingError.length > 0}
        animationType="slide"
        onRequestClose={() => {
          setViewingOrder(null);
          setViewingError("");
          setViewingLoading(false);
        }}
      >
        <RtlHost style={styles.addressModalScreen}>
          <View
            style={[
              styles.addressModalHeader,
              { paddingTop: Math.max(insets.top, 12) + 8 },
            ]}
          >
            <Text style={styles.addressModalTitle}>
              {viewingOrder ? `طلب ${viewingOrder.code}` : "تفاصيل الطلب"}
            </Text>
            <ModalCloseButton
              onPress={() => {
                setViewingOrder(null);
                setViewingError("");
                setViewingLoading(false);
              }}
            />
          </View>
          <ScrollView
            style={styles.addressModalScroll}
            contentContainerStyle={[
              styles.addressModalBody,
              { paddingBottom: Math.max(insets.bottom, 16) + 32 },
            ]}
          >
            {viewingLoading ? (
              <ScreenPlaceholder lines={5} label="جاري تحميل التفاصيل…" />
            ) : viewingError.length > 0 ? (
              <Text style={styles.dutyError} accessibilityRole="alert">
                {viewingError}
              </Text>
            ) : viewingOrder ? (
              <View style={styles.orderDetailStack}>
                <View style={[styles.reportCard, styles.reportCardFull]}>
                  <Text style={styles.orderHistoryStatus}>
                    {ORDER_STATUS_LABELS[viewingOrder.status]}
                  </Text>
                  <Text style={styles.addressCardValue}>
                    {viewingOrder.customerName?.trim() || "بدون اسم"}
                  </Text>
                  <Text
                    style={[styles.reportLabel, { writingDirection: "ltr" }]}
                  >
                    {viewingOrder.customerPhone}
                  </Text>
                  {viewingOrder.assignedCaptainName ? (
                    <Text style={styles.reportLabel}>
                      الكابتن: {viewingOrder.assignedCaptainName}
                    </Text>
                  ) : null}
                  {(viewingOrder.areaLabel || viewingOrder.addressLine) ? (
                    <Text style={styles.reportLabel}>
                      {[viewingOrder.areaLabel, viewingOrder.addressLine]
                        .filter(Boolean)
                        .join(" — ")}
                    </Text>
                  ) : null}
                </View>

                <Text style={styles.sectionHeading}>المشتريات</Text>
                {viewingOrder.items.length === 0 ? (
                  <Text style={styles.reportIntro}>لا بنود</Text>
                ) : (
                  viewingOrder.items.map((item) => (
                    <View
                      key={item.id}
                      style={[styles.reportCard, styles.reportCardFull]}
                    >
                      <Text style={styles.addressCardValue}>
                        {item.description}
                      </Text>
                      <Text style={styles.reportLabel}>
                        الكمية {item.quantity}
                        {item.lineAmount !== "0"
                          ? ` · ${item.lineAmount} ل.س`
                          : ""}
                      </Text>
                    </View>
                  ))
                )}

                <View style={[styles.reportCard, styles.reportCardFull]}>
                  {viewingOrder.itemsSubtotal ? (
                    <Text style={styles.reportLabel}>
                      المشتريات: {viewingOrder.itemsSubtotal} ل.س
                    </Text>
                  ) : null}
                  {viewingOrder.waitFee && viewingOrder.waitFee !== "0" ? (
                    <Text style={styles.reportLabel}>
                      الانتظار: {viewingOrder.waitFee} ل.س
                    </Text>
                  ) : null}
                  {viewingOrder.deliveryFee ? (
                    <Text style={styles.reportLabel}>
                      التوصيل: {viewingOrder.deliveryFee} ل.س
                    </Text>
                  ) : null}
                  {viewingOrder.customerTotal ? (
                    <Text style={styles.orderHistoryTotal}>
                      الإجمالي: {viewingOrder.customerTotal} ل.س
                    </Text>
                  ) : null}
                </View>

                <Text style={styles.sectionHeading}>تتبع الطلب</Text>
                <View style={styles.timelineList}>
                  {viewingOrder.timeline.length === 0 ? (
                    <View style={styles.timelineRow}>
                      <View style={styles.timelineDot} />
                      <View style={styles.timelineBody}>
                        <Text style={styles.timelineTitle}>إنشاء الطلب</Text>
                        <Text style={styles.timelineMeta}>
                          {formatCustomerDateTime(viewingOrder.availableAt)}
                        </Text>
                      </View>
                    </View>
                  ) : (
                    viewingOrder.timeline.map((entry, index) => (
                      <View
                        key={`${entry.toStatus}-${entry.at}-${index}`}
                        style={styles.timelineRow}
                      >
                        <View
                          style={[
                            styles.timelineDot,
                            entry.toStatus === "DELIVERED" ||
                            entry.toStatus === "COMPLETED"
                              ? styles.timelineDotDone
                              : null,
                            entry.toStatus === "CANCELLED"
                              ? styles.timelineDotCancel
                              : null,
                          ]}
                        />
                        <View style={styles.timelineBody}>
                          <Text style={styles.timelineTitle}>
                            {timelineEventLabel(entry)}
                          </Text>
                          <Text style={styles.timelineMeta}>
                            {formatCustomerDateTime(entry.at)}
                            {entry.actorName ? ` · ${entry.actorName}` : ""}
                          </Text>
                          {entry.note ? (
                            <Text style={styles.reportLabel}>{entry.note}</Text>
                          ) : null}
                        </View>
                      </View>
                    ))
                  )}
                </View>
              </View>
            ) : null}
          </ScrollView>
        </RtlHost>
      </Modal>

      <Modal
        visible={editing !== null}
        animationType="slide"
        onRequestClose={() => setEditing(null)}
      >
        <RtlHost style={styles.addressModalScreen}>
          <KeyboardAvoidingView
            style={styles.addressModalScreen}
            behavior={Platform.OS === "ios" ? "padding" : undefined}
            keyboardVerticalOffset={Platform.OS === "ios" ? 12 : 0}
          >
            <View
              style={[
                styles.addressModalHeader,
                { paddingTop: Math.max(insets.top, 12) + 8 },
              ]}
            >
              <Text style={styles.addressModalTitle}>
                {editing === "new" ? "عنوان جديد" : "تعديل العنوان"}
              </Text>
              <ModalCloseButton
                onPress={() => {
                  setMapOpen(false);
                  setLocationHint("");
                  setEditing(null);
                }}
              />
            </View>
            <ScrollView
              style={styles.addressModalScroll}
              contentContainerStyle={[
                styles.addressModalBody,
                { paddingBottom: Math.max(insets.bottom, 16) + 32 },
              ]}
              keyboardShouldPersistTaps="handled"
              keyboardDismissMode="on-drag"
              nestedScrollEnabled
            >
              {addressError ? (
                <Text style={styles.dutyError} accessibilityRole="alert">
                  {addressError}
                </Text>
              ) : null}
              <Text style={styles.addressFieldLabel}>الوسم</Text>
              <TextInput
                style={styles.passwordInput}
                value={draft.label}
                onChangeText={(value) =>
                  setDraft((current) => ({ ...current, label: value }))
                }
                placeholder="المنزل، العمل…"
                placeholderTextColor={theme.muted}
                maxLength={80}
              />
              <Text style={styles.addressFieldLabel}>المنطقة</Text>
              <TextInput
                style={styles.passwordInput}
                value={draft.areaLabel}
                onChangeText={(value) =>
                  setDraft((current) => ({ ...current, areaLabel: value }))
                }
                placeholder="اسم المنطقة"
                placeholderTextColor={theme.muted}
                maxLength={160}
              />
              <Text style={styles.addressFieldLabel}>تفاصيل العنوان</Text>
              <TextInput
                style={[styles.passwordInput, styles.addressTextarea]}
                value={draft.addressLine}
                onChangeText={(value) =>
                  setDraft((current) => ({ ...current, addressLine: value }))
                }
                placeholder="الشارع، أقرب نقطة…"
                placeholderTextColor={theme.muted}
                multiline
                textAlignVertical="top"
                maxLength={500}
              />
              <Text style={styles.addressFieldLabel}>موقع واتساب / رابط خريطة</Text>
              <Text style={styles.locationHelp}>
                من واتساب: اضغط مطولاً على رسالة الموقع ← نسخ، ثم «لصق من
                الحافظة» هنا.
              </Text>
              <TextInput
                style={styles.locationLinkField}
                value={draft.locationLink}
                onChangeText={(value) => {
                  setDraft((current) => ({
                    ...current,
                    locationLink: value,
                  }));
                  void resolveLocationText(value).then((point) => {
                    if (!point) {
                      return;
                    }
                    setDraft((current) =>
                      current.locationLink === value
                        ? { ...current, point }
                        : current,
                    );
                    setLocationHint("تم التقاط الموقع من الرابط");
                  });
                }}
                placeholder="الصق رابط maps.google أو maps.app.goo.gl"
                placeholderTextColor={theme.muted}
                autoCapitalize="none"
                autoCorrect={false}
                multiline
                textAlignVertical="top"
              />
              <View style={styles.locationActions}>
                <Pressable
                  style={[
                    styles.locationBtn,
                    locationBusy ? { opacity: 0.7 } : null,
                  ]}
                  disabled={locationBusy}
                  onPress={() => {
                    void Clipboard.getStringAsync().then((text) =>
                      applyLocationPaste(text),
                    );
                  }}
                  accessibilityRole="button"
                  accessibilityLabel="لصق الموقع من الحافظة"
                >
                  {locationBusy ? (
                    <ButtonSpinner />
                  ) : (
                    <Ionicons
                      name="clipboard-outline"
                      size={18}
                      color={theme.primary}
                    />
                  )}
                  <Text style={styles.locationBtnText}>لصق من الحافظة</Text>
                </Pressable>
                <Pressable
                  style={styles.locationBtn}
                  onPress={() => setMapOpen(true)}
                  accessibilityRole="button"
                >
                  <Ionicons
                    name="map-outline"
                    size={18}
                    color={theme.primary}
                  />
                  <Text style={styles.locationBtnText}>من خرائط جوجل</Text>
                </Pressable>
                {draft.point ? (
                  <Pressable
                    style={styles.locationBtn}
                    onPress={() => {
                      setDraft((current) => ({
                        ...current,
                        point: null,
                        locationLink: "",
                      }));
                      setLocationHint("");
                    }}
                    accessibilityRole="button"
                  >
                    <Text style={styles.dutyError}>مسح الموقع</Text>
                  </Pressable>
                ) : null}
              </View>
              {locationHint ? (
                <Text
                  style={
                    draft.point ? styles.locationOk : styles.locationWarn
                  }
                >
                  {locationHint}
                </Text>
              ) : null}
              {draft.point ? (
                <Text style={styles.locationCoords}>
                  {formatPoint(draft.point)}
                </Text>
              ) : (
                <Text style={styles.reportIntro}>لم يُحدد موقع بعد</Text>
              )}
              <Pressable
                style={styles.addressDefaultRow}
                onPress={() =>
                  setDraft((current) => ({
                    ...current,
                    isDefault: !current.isDefault,
                  }))
                }
                accessibilityRole="checkbox"
                accessibilityState={{ checked: draft.isDefault }}
              >
                <Switch
                  value={draft.isDefault}
                  onValueChange={(value) =>
                    setDraft((current) => ({ ...current, isDefault: value }))
                  }
                />
                <Text style={styles.addressDefaultLabel}>عنوان افتراضي</Text>
              </Pressable>
              <Pressable
                style={[
                  styles.addressSaveBtn,
                  addressPending ? styles.addressSaveBusy : null,
                ]}
                disabled={addressPending}
                onPress={() => void saveAddress()}
                accessibilityRole="button"
              >
                {addressPending ? (
                  <ButtonSpinner light />
                ) : (
                  <Text style={styles.addressSaveText}>حفظ</Text>
                )}
              </Pressable>
            </ScrollView>
          </KeyboardAvoidingView>
        </RtlHost>
      </Modal>

      <MapPickModal
        visible={mapOpen}
        initial={draft.point}
        onClose={() => setMapOpen(false)}
        onPick={(point) => {
          setLocationFromPoint(point);
          setMapOpen(false);
        }}
      />

      <Modal
        visible={deleting !== null}
        transparent
        animationType="fade"
        onRequestClose={() => setDeleting(null)}
      >
        <RtlHost style={styles.confirmScrim}>
          <View style={styles.confirmCard}>
            <Text style={styles.confirmTitle}>حذف العنوان؟</Text>
            <Text style={styles.confirmMessage}>
              {deleting
                ? [
                    deleting.label,
                    deleting.areaLabel,
                    deleting.addressLine,
                  ]
                    .filter(Boolean)
                    .join(" — ") || "هذا العنوان"
                : ""}
            </Text>
            {addressError ? (
              <Text style={styles.dutyError} accessibilityRole="alert">
                {addressError}
              </Text>
            ) : null}
            <View style={styles.confirmActions}>
              <Pressable
                style={[
                  styles.confirmDanger,
                  addressPending ? { opacity: 0.7 } : null,
                ]}
                disabled={addressPending}
                onPress={() => void confirmRemoveAddress()}
                accessibilityRole="button"
              >
                {addressPending ? (
                  <ButtonSpinner light />
                ) : (
                  <Text style={styles.confirmDangerText}>حذف</Text>
                )}
              </Pressable>
              <Pressable
                style={styles.confirmQuiet}
                onPress={() => setDeleting(null)}
                accessibilityRole="button"
              >
                <Text style={styles.confirmQuietText}>تراجع</Text>
              </Pressable>
            </View>
          </View>
        </RtlHost>
      </Modal>
    </>
  );
}

function readPageMeta(body: unknown): PageMeta | null {
  if (!body || typeof body !== "object" || !("page" in body)) {
    return null;
  }
  const page = body.page;
  if (!page || typeof page !== "object") {
    return null;
  }
  const record = page as Record<string, unknown>;
  if (
    typeof record.page !== "number" ||
    typeof record.pageSize !== "number" ||
    typeof record.total !== "number" ||
    typeof record.pageCount !== "number"
  ) {
    return null;
  }
  return {
    page: record.page,
    pageSize: record.pageSize,
    total: record.total,
    pageCount: record.pageCount,
  };
}

function historyDate(order: OrderDetail): string {
  return formatCustomerDate(order.timeline[0]?.at);
}

function CaptainOrderHistoryPage({
  session,
  onSession,
}: {
  session: Session;
  onSession: (session: Session) => void;
}) {
  const theme = useTheme();
  const styles = useStyles();
  const [orders, setOrders] = useState<OrderDetail[]>([]);
  const [page, setPage] = useState<PageMeta | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState("");
  const loadingMoreRef = useRef(false);
  const pageRef = useRef<PageMeta | null>(null);
  const listHeightRef = useRef(0);
  const loadSeq = useRef(0);

  const loadPage = useCallback(
    async (nextPage: number, append: boolean) => {
      if (append && loadingMoreRef.current) {
        return;
      }
      const seq = loadSeq.current + 1;
      loadSeq.current = seq;
      if (append) {
        loadingMoreRef.current = true;
        setLoadingMore(true);
      } else {
        setLoading(true);
      }
      const response = await apiFetch(
        session,
        `/orders/mine?page=${nextPage}&pageSize=${CAPTAIN_HISTORY_PAGE_SIZE}&status=${CAPTAIN_HISTORY_STATUSES}`,
        { method: "GET" },
        onSession,
      );
      if (seq !== loadSeq.current) {
        return;
      }
      if (!response?.ok) {
        const body: unknown = await response?.json().catch(() => null);
        setError(messageOf(body, "تعذر تحميل سجل الطلبات"));
        if (!append) {
          setOrders([]);
          setPage(null);
          pageRef.current = null;
        }
        setLoading(false);
        setLoadingMore(false);
        loadingMoreRef.current = false;
        return;
      }
      const body: unknown = await response.json().catch(() => null);
      if (seq !== loadSeq.current) {
        return;
      }
      const listed =
        body &&
        typeof body === "object" &&
        "orders" in body &&
        Array.isArray(body.orders)
          ? (body.orders as OrderDetail[])
          : [];
      const meta = readPageMeta(body);
      setOrders((current) => {
        if (!append) {
          return listed;
        }
        const seen = new Set(current.map((order) => order.id));
        return [...current, ...listed.filter((order) => !seen.has(order.id))];
      });
      setPage(meta);
      pageRef.current = meta;
      setError("");
      setLoading(false);
      setLoadingMore(false);
      loadingMoreRef.current = false;
    },
    [onSession, session],
  );

  useEffect(() => {
    void loadPage(1, false);
  }, [loadPage]);

  function loadNext() {
    const current = pageRef.current;
    if (!current || current.page >= current.pageCount || loadingMoreRef.current) {
      return;
    }
    void loadPage(current.page + 1, true);
  }

  return (
    <FlatList
      style={styles.historyList}
      data={orders}
      keyExtractor={(order) => order.id}
      contentContainerStyle={styles.profilePage}
      onEndReached={loadNext}
      onEndReachedThreshold={0.35}
      onLayout={(event) => {
        listHeightRef.current = event.nativeEvent.layout.height;
      }}
      onContentSizeChange={(_width, height) => {
        if (listHeightRef.current > 0 && height <= listHeightRef.current + 24) {
          loadNext();
        }
      }}
      ListHeaderComponent={
        <View style={styles.historyHeader}>
          <Text style={styles.pageTitle}>سجل الطلبات</Text>
          <Text style={styles.reportIntro}>
            كل الطلبات المسندة إليك. تُحمَّل الدفعة التالية عند الوصول لنهاية
            القائمة.
          </Text>
          {page ? (
            <Text style={styles.reportLabel}>
              {page.total} طلب
            </Text>
          ) : null}
          {loading ? (
            <ScreenPlaceholder lines={4} label="جاري تحميل سجل الطلبات…" />
          ) : null}
          {error.length > 0 ? (
            <Text style={styles.dutyError} accessibilityRole="alert">
              {error}
            </Text>
          ) : null}
        </View>
      }
      ListEmptyComponent={
        loading || error.length > 0 ? null : (
          <Text style={styles.reportIntro}>لا طلبات مسجّلة</Text>
        )
      }
      ListFooterComponent={
        loadingMore ? (
          <View style={styles.historyFooter}>
            <ActivityIndicator color={theme.primary} />
            <Text style={styles.reportLabel}>جاري تحميل الدفعة التالية…</Text>
          </View>
        ) : page && orders.length > 0 && page.page >= page.pageCount ? (
          <Text style={styles.reportIntro}>تم عرض كل الطلبات</Text>
        ) : null
      }
      renderItem={({ item: order }) => (
        <View style={[styles.reportCard, styles.reportCardFull, styles.orderHistoryCard]}>
          <View style={styles.orderHistoryHeader}>
            <Text style={styles.orderHistoryStatus}>
              {ORDER_STATUS_LABELS[order.status]}
            </Text>
            <Text style={styles.orderHistoryCode}>{order.code}</Text>
          </View>
          <Text style={styles.orderHistorySummary} numberOfLines={2}>
            {order.customerName?.trim() || "بدون اسم"}
          </Text>
          <Text style={styles.reportLabel}>{historyDate(order)}</Text>
          <View style={styles.historyMoneyRow}>
            <Text style={styles.reportLabel}>
              التوصيل{" "}
              <Text style={styles.ltrValue}>{order.deliveryFee ?? "—"}</Text>
            </Text>
            <Text style={styles.reportLabel}>
              الانتظار{" "}
              <Text style={styles.ltrValue}>{order.waitFee ?? "—"}</Text>
            </Text>
          </View>
          <View style={styles.historyMoneyRow}>
            <Text style={styles.reportLabel}>
              العمولة{" "}
              <Text style={styles.ltrValue}>{order.commissionAmount ?? "—"}</Text>
            </Text>
            <Text style={styles.reportLabel}>
              أجرك{" "}
              <Text style={styles.ltrValue}>
                {order.captainDeliveryEarning ?? "—"}
              </Text>
            </Text>
          </View>
          <View style={styles.orderHistoryFooter}>
            {order.customerTotal ? (
              <Text style={styles.orderHistoryTotal}>
                {order.customerTotal} ل.س
              </Text>
            ) : (
              <Text style={styles.reportLabel}>بدون إجمالي</Text>
            )}
          </View>
        </View>
      )}
    />
  );
}

function WorkReportsPage({
  session,
  onSession,
}: {
  session: Session;
  onSession: (session: Session) => void;
}) {
  const theme = useTheme();
  const styles = useStyles();
  const now = new Date();
  const [year, setYear] = useState(now.getFullYear());
  const [month, setMonth] = useState(now.getMonth() + 1);
  const [report, setReport] = useState<CaptainWorkReport | null>(null);
  const [fines, setFines] = useState<CaptainFineView[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError("");
    void Promise.all([
      apiFetch(
        session,
        `/captains/me/reports?year=${year}&month=${month}`,
        { method: "GET" },
        onSession,
      ),
      apiFetch(
        session,
        "/finance/fines/mine?page=1&pageSize=50",
        { method: "GET" },
        onSession,
      ),
    ]).then(async ([reportResponse, finesResponse]) => {
      if (!active) {
        return;
      }
      if (!reportResponse?.ok) {
        const body: unknown = await reportResponse?.json().catch(() => null);
        setReport(null);
        setError(messageOf(body, "تعذر تحميل تقرير العمل"));
        setLoading(false);
        return;
      }
      const body: unknown = await reportResponse.json();
      if (
        body &&
        typeof body === "object" &&
        "report" in body &&
        body.report &&
        typeof body.report === "object"
      ) {
        setReport(body.report as CaptainWorkReport);
        setError("");
      } else {
        setReport(null);
        setError("تعذر قراءة تقرير العمل");
      }
      if (finesResponse?.ok) {
        const finesBody: unknown = await finesResponse.json().catch(() => null);
        if (
          finesBody &&
          typeof finesBody === "object" &&
          "fines" in finesBody &&
          Array.isArray(finesBody.fines)
        ) {
          setFines(finesBody.fines as CaptainFineView[]);
        } else {
          setFines([]);
        }
      } else {
        setFines([]);
      }
      setLoading(false);
    });
    return () => {
      active = false;
    };
  }, [session, onSession, year, month]);

  function shiftMonth(delta: number) {
    const date = new Date(year, month - 1 + delta, 1);
    const nextYear = date.getFullYear();
    const nextMonth = date.getMonth() + 1;
    const ceiling = new Date(now.getFullYear(), now.getMonth(), 1);
    if (date.getTime() > ceiling.getTime()) {
      return;
    }
    setYear(nextYear);
    setMonth(nextMonth);
  }

  const canGoNext =
    year < now.getFullYear() ||
    (year === now.getFullYear() && month < now.getMonth() + 1);

  return (
    <ScrollView contentContainerStyle={styles.profilePage}>
      <Text style={styles.pageTitle}>تقارير العمل</Text>
      <Text style={styles.reportIntro}>
        كل الطلبات المكتملة خلال الشهر، بما فيها المسدّدة، لمعرفة دخلك الشهري.
      </Text>

      <View style={styles.monthBar}>
        <Pressable
          style={({ pressed }) => [
            styles.monthBtn,
            pressed ? styles.pressed : null,
          ]}
          onPress={() => shiftMonth(-1)}
          accessibilityRole="button"
          accessibilityLabel="الشهر السابق"
        >
          <Ionicons name="chevron-forward" size={22} color={theme.text} />
        </Pressable>
        <Text style={styles.monthLabel}>
          {MONTH_LABELS[month - 1]} {year}
        </Text>
        <Pressable
          style={({ pressed }) => [
            styles.monthBtn,
            !canGoNext ? styles.monthBtnDisabled : null,
            pressed && canGoNext ? styles.pressed : null,
          ]}
          onPress={() => shiftMonth(1)}
          disabled={!canGoNext}
          accessibilityRole="button"
          accessibilityLabel="الشهر التالي"
        >
          <Ionicons
            name="chevron-back"
            size={22}
            color={canGoNext ? theme.text : theme.muted}
          />
        </Pressable>
      </View>

      {loading ? (
        <ScreenPlaceholder lines={5} label="جاري تحميل التقرير…" />
      ) : error.length > 0 ? (
        <Text style={styles.dutyError} accessibilityRole="alert">
          {error}
        </Text>
      ) : report ? (
        <View style={styles.reportGrid}>
          <View style={[styles.reportCard, styles.reportHero]}>
            <Text style={styles.reportLabel}>صافي أجرك</Text>
            <Text style={styles.reportHeroValue}>
              {report.captainEarnings} ل.س
            </Text>
          </View>
          <View style={styles.reportCard}>
            <Text style={styles.reportLabel}>أجور التوصيل</Text>
            <Text style={styles.reportValue}>{report.totalDeliveryFees}</Text>
          </View>
          <View style={styles.reportCard}>
            <Text style={styles.reportLabel}>عمولة الشركة</Text>
            <Text style={styles.reportValue}>{report.companyCommission}</Text>
          </View>
          <View style={styles.reportCard}>
            <Text style={styles.reportLabel}>طلبات مكتملة</Text>
            <Text style={styles.reportValue}>{report.completedCount}</Text>
          </View>
          <View style={styles.reportCard}>
            <Text style={styles.reportLabel}>ملغاة</Text>
            <Text style={styles.reportValue}>{report.cancelledCount}</Text>
          </View>
          <View style={styles.reportCard}>
            <Text style={styles.reportLabel}>إجمالي العملاء</Text>
            <Text style={styles.reportValue}>{report.totalCustomerAmount}</Text>
          </View>
          <View style={styles.reportCard}>
            <Text style={styles.reportLabel}>قيمة المشتريات</Text>
            <Text style={styles.reportValue}>{report.totalItemsSubtotal}</Text>
          </View>
        </View>
      ) : null}

      <Text style={styles.sectionHeading}>الغرامات</Text>
      <Text style={styles.reportIntro}>
        الغرامات المفتوحة تُسدَّد مع العمولة، والسجل يبقى للمرجعية.
      </Text>
      {(() => {
        const openTotal = fines
          .filter((fine) => !fine.settledAt)
          .reduce((sum, fine) => sum + Number(fine.amount || 0), 0);
        return (
          <View style={styles.reportGrid}>
            <View style={styles.reportCard}>
              <Text style={styles.reportLabel}>غرامات مفتوحة</Text>
              <Text style={styles.reportValue}>{String(openTotal)}</Text>
            </View>
            {fines.length === 0 ? (
              <Text style={styles.reportIntro}>لا غرامات مسجّلة</Text>
            ) : (
              fines.map((fine) => (
                <View key={fine.id} style={styles.reportCard}>
                  <View style={styles.orderHistoryHeader}>
                    <Text style={styles.reportLabel}>
                      {fine.settledAt ? "مسددة" : "مفتوحة"}
                    </Text>
                    <Text style={styles.orderHistoryCode}>{fine.amount}</Text>
                  </View>
                  <Text style={styles.reportValue}>{fine.reason}</Text>
                  <Text style={styles.reportLabel}>
                    {formatCustomerDate(fine.createdAt)}
                    {fine.settledAt
                      ? ` · سُددت ${formatCustomerDate(fine.settledAt)}`
                      : ""}
                  </Text>
                </View>
              ))
            )}
          </View>
        );
      })()}
    </ScrollView>
  );
}

function Sidebar({
  visible,
  bottomInset,
  duty,
  canCustomers,
  canStores,
  onClose,
  onOpenProfile,
  onOpenReports,
  onOpenHistory,
  onOpenCustomers,
  onOpenStores,
  onOpenMap,
  onLogout,
}: {
  visible: boolean;
  bottomInset: number;
  duty?: DutySwitchProps | null;
  canCustomers?: boolean;
  canStores?: boolean;
  onClose: () => void;
  onOpenProfile: () => void;
  onOpenReports?: () => void;
  onOpenHistory?: () => void;
  onOpenCustomers?: () => void;
  onOpenStores?: () => void;
  onOpenMap?: () => void;
  onLogout: () => void;
}) {
  const theme = useTheme();
  const styles = useStyles();
  const insets = useSafeAreaInsets();
  const [updateOpen, setUpdateOpen] = useState(false);

  return (
    <>
    <Modal
      visible={visible}
      animationType="fade"
      transparent
      statusBarTranslucent
      onRequestClose={onClose}
    >
      <RtlHost style={styles.sidebarRoot}>
        <Pressable
          style={styles.sidebarScrim}
          onPress={onClose}
          accessibilityRole="button"
          accessibilityLabel="إغلاق القائمة"
        />
        <View
          style={[
            styles.sidebarPanel,
            {
              paddingTop: Math.max(insets.top, 12) + 4,
              paddingBottom: Math.max(bottomInset, 12) + 4,
            },
          ]}
        >
          <View style={styles.sidebarHeader}>
            <Text style={styles.sidebarTitle}>القائمة</Text>
            <Pressable
              style={styles.sidebarClose}
              onPress={onClose}
              accessibilityRole="button"
              accessibilityLabel="إغلاق"
            >
              <Ionicons name="close" size={22} color={theme.text} />
            </Pressable>
          </View>

          <View style={styles.sidebarBody}>
            <ThemePreferenceControl />
            {duty ? (
              <View style={styles.dutyCard}>
                <View style={styles.dutyTop}>
                  <View style={styles.dutyCopy}>
                    <Text style={styles.dutyTitle}>حالة العمل</Text>
                    <Text
                      style={[
                        styles.dutyStatus,
                        duty.available ? styles.dutyStatusOn : styles.dutyStatusOff,
                      ]}
                    >
                      {duty.statusLabel}
                    </Text>
                  </View>
                  <Switch
                    value={duty.available}
                    disabled={duty.disabled || duty.pending}
                    onValueChange={duty.onToggle}
                    trackColor={{ false: theme.switchOff, true: theme.switchOn }}
                    thumbColor={
                      duty.available ? theme.primaryButton : theme.switchThumb
                    }
                    ios_backgroundColor={theme.switchOff}
                    accessibilityLabel="تبديل التوفر"
                  />
                </View>
                <Text style={styles.dutyHint}>
                  {duty.available ? "متاح لاستلام الطلبات" : "غير متاح لاستلام الطلبات"}
                </Text>
                {duty.error && duty.error.length > 0 ? (
                  <Text style={styles.dutyError} accessibilityRole="alert">
                    {duty.error}
                  </Text>
                ) : null}
              </View>
            ) : null}

            {onOpenReports ? (
              <Pressable
                style={({ pressed }) => [
                  styles.navItem,
                  pressed ? styles.pressed : null,
                ]}
                onPress={onOpenReports}
                accessibilityRole="button"
              >
                <View style={styles.navIcon}>
                  <Ionicons
                    name="stats-chart-outline"
                    size={20}
                    color={theme.primary}
                  />
                </View>
                <Text style={styles.navLabel}>تقارير العمل</Text>
                <Ionicons name="chevron-back" size={18} color={theme.muted} />
              </Pressable>
            ) : null}

            {onOpenHistory ? (
              <Pressable
                style={({ pressed }) => [
                  styles.navItem,
                  pressed ? styles.pressed : null,
                ]}
                onPress={onOpenHistory}
                accessibilityRole="button"
              >
                <View style={styles.navIcon}>
                  <Ionicons
                    name="receipt-outline"
                    size={20}
                    color={theme.primary}
                  />
                </View>
                <Text style={styles.navLabel}>سجل الطلبات</Text>
                <Ionicons name="chevron-back" size={18} color={theme.muted} />
              </Pressable>
            ) : null}

            {onOpenMap ? (
              <Pressable
                style={({ pressed }) => [
                  styles.navItem,
                  pressed ? styles.pressed : null,
                ]}
                onPress={onOpenMap}
                accessibilityRole="button"
              >
                <View style={styles.navIcon}>
                  <Ionicons name="map-outline" size={20} color={theme.primary} />
                </View>
                <Text style={styles.navLabel}>توزع الكباتن</Text>
                <Ionicons name="chevron-back" size={18} color={theme.muted} />
              </Pressable>
            ) : null}

            {onOpenStores || canStores ? (
              <Pressable
                style={({ pressed }) => [
                  styles.navItem,
                  pressed ? styles.pressed : null,
                ]}
                onPress={onOpenStores}
                accessibilityRole="button"
              >
                <View style={styles.navIcon}>
                  <Ionicons
                    name="storefront-outline"
                    size={20}
                    color={theme.primary}
                  />
                </View>
                <Text style={styles.navLabel}>المحلات والمتاجر</Text>
                <Ionicons name="chevron-back" size={18} color={theme.muted} />
              </Pressable>
            ) : null}

            {onOpenCustomers || canCustomers ? (
              <Pressable
                style={({ pressed }) => [
                  styles.navItem,
                  pressed ? styles.pressed : null,
                ]}
                onPress={onOpenCustomers}
                accessibilityRole="button"
              >
                <View style={styles.navIcon}>
                  <Ionicons
                    name="people-outline"
                    size={20}
                    color={theme.primary}
                  />
                </View>
                <Text style={styles.navLabel}>الزبائن</Text>
                <Ionicons name="chevron-back" size={18} color={theme.muted} />
              </Pressable>
            ) : null}

            <Pressable
              style={({ pressed }) => [
                styles.navItem,
                pressed ? styles.pressed : null,
              ]}
              onPress={onOpenProfile}
              accessibilityRole="button"
            >
              <View style={styles.navIcon}>
                <Ionicons name="person-outline" size={20} color={theme.primary} />
              </View>
              <Text style={styles.navLabel}>الملف الشخصي</Text>
              <Ionicons name="chevron-back" size={18} color={theme.muted} />
            </Pressable>
          </View>

          <View style={styles.sidebarFooter}>
            <Pressable
              style={({ pressed }) => [
                styles.navItem,
                pressed ? styles.pressed : null,
              ]}
              onPress={() => {
                onClose();
                setUpdateOpen(true);
              }}
              accessibilityRole="button"
            >
              <View style={styles.navIcon}>
                <Ionicons
                  name="cloud-download-outline"
                  size={20}
                  color={theme.primary}
                />
              </View>
              <Text style={styles.navLabel}>التحقق من التحديث</Text>
            </Pressable>
            <Pressable
              style={({ pressed }) => [
                styles.logoutButton,
                pressed ? styles.pressed : null,
              ]}
              onPress={onLogout}
              accessibilityRole="button"
            >
              <Ionicons name="log-out-outline" size={20} color={theme.dangerFg} />
              <Text style={styles.logoutText} numberOfLines={1}>
                تسجيل الخروج
              </Text>
            </Pressable>
            <Text style={styles.versionText}>الإصدار {APP_VERSION}</Text>
          </View>
        </View>
      </RtlHost>
    </Modal>
    {updateOpen ? (
      <ManualUpdateModal onClose={() => setUpdateOpen(false)} />
    ) : null}
    </>
  );
}

const useStyles = createStyles((theme) => ({
  root: { flex: 1, backgroundColor: theme.background, direction: "rtl" },
  topBarWrap: {
    position: "absolute",
    top: 0,
    left: 0,
    right: 0,
    zIndex: 20,
    paddingHorizontal: 16,
  },
  topBar: {
    height: TOP_BAR_HEIGHT,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 14,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: theme.border,
    backgroundColor: theme.surface,
    shadowColor: theme.shadow,
    shadowOpacity: 0.1,
    shadowRadius: 14,
    shadowOffset: { width: 0, height: 6 },
    elevation: 8,
  },
  logo: {
    width: 118,
    height: 36,
    resizeMode: "contain",
    backgroundColor: theme.logoPlate,
    borderRadius: 8,
  },
  menuButton: {
    width: 40,
    height: 40,
    borderRadius: 12,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: theme.surfaceMuted,
  },
  pressed: { opacity: 0.7 },
  body: { flex: 1 },
  bodyInner: { flex: 1 },
  mainLayer: { flex: 1 },
  chromeOverlay: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: theme.background,
    zIndex: 10,
  },
  modalCloseHit: {
    width: 40,
    height: 40,
    borderRadius: 12,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: theme.surfaceMuted,
  },
  profileFlex: { flex: 1 },
  customerHeader: {
    width: "100%",
    gap: 10,
    alignItems: "stretch",
  },
  listChip: {
    alignSelf: "flex-start",
    borderRadius: 999,
    borderWidth: 1,
    borderColor: theme.border,
    backgroundColor: theme.surface,
    paddingHorizontal: 12,
    paddingVertical: 6,
  },
  listChipText: {
    color: theme.primary,
    fontSize: 13,
    fontWeight: "700",
    writingDirection: "rtl",
    textAlign: "right",
  },
  sectionTitle: {
    width: "100%",
    color: theme.text,
    fontSize: 17,
    fontWeight: "700",
    writingDirection: "rtl",
    textAlign: "right",
  },
  passwordCard: {
    width: "100%",
    borderRadius: 16,
    borderWidth: 1,
    borderColor: theme.border,
    backgroundColor: theme.surface,
    paddingHorizontal: 14,
    paddingVertical: 14,
    gap: 12,
  },
  passwordField: { gap: 6 },
  passwordInput: {
    height: 52,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: theme.border,
    backgroundColor: theme.surfaceMuted,
    paddingHorizontal: 12,
    color: theme.text,
    writingDirection: "ltr",
    textAlign: "right",
    textAlignVertical: "center",
  },
  passwordError: {
    color: theme.dangerFg,
    fontSize: 13,
    writingDirection: "rtl",
    textAlign: "right",
  },
  passwordDone: {
    color: theme.okFg,
    fontSize: 13,
    fontWeight: "600",
    writingDirection: "rtl",
    textAlign: "right",
  },
  passwordButton: {
    minHeight: 48,
    borderRadius: 12,
    backgroundColor: theme.primaryButton,
    alignItems: "center",
    justifyContent: "center",
  },
  passwordButtonBusy: { opacity: 0.75 },
  passwordButtonText: {
    color: theme.onPrimary,
    fontSize: 15,
    fontWeight: "700",
    writingDirection: "rtl",
    textAlign: "center",
  },
  sidebarRoot: {
    flex: 1,
    direction: "rtl",
    backgroundColor: "transparent",
  },
  sidebarScrim: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: "rgba(15, 23, 42, 0.45)",
  },
  sidebarPanel: {
    position: "absolute",
    top: 0,
    bottom: 0,
    // Logical start = right in Arabic RTL (not affected by left/right swap).
    start: 0,
    width: "82%",
    maxWidth: 340,
    backgroundColor: theme.surface,
    borderTopStartRadius: 0,
    borderBottomStartRadius: 0,
    borderTopEndRadius: 28,
    borderBottomEndRadius: 28,
    overflow: "hidden",
    elevation: 16,
    shadowColor: theme.shadow,
    shadowOpacity: 0.22,
    shadowRadius: 20,
    shadowOffset: { width: -6, height: 0 },
  },
  sidebarHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 18,
    paddingBottom: 12,
    borderBottomWidth: 1,
    borderBottomColor: theme.border,
  },
  sidebarTitle: {
    color: theme.text,
    fontSize: 18,
    fontWeight: "700",
    writingDirection: "rtl",
    textAlign: "right",
  },
  sidebarClose: {
    width: 36,
    height: 36,
    borderRadius: 10,
    alignItems: "center",
    justifyContent: "center",
  },
  sidebarBody: {
    flex: 1,
    paddingHorizontal: 16,
    paddingTop: 16,
    gap: 8,
  },
  dutyCard: {
    borderRadius: 16,
    borderWidth: 1,
    borderColor: theme.border,
    backgroundColor: theme.warmBg,
    paddingHorizontal: 14,
    paddingVertical: 14,
    gap: 8,
  },
  dutyTop: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 12,
  },
  dutyCopy: {
    flex: 1,
    gap: 4,
  },
  dutyTitle: {
    color: theme.text,
    fontSize: 15,
    fontWeight: "700",
    writingDirection: "rtl",
    textAlign: "right",
  },
  dutyStatus: {
    fontSize: 13,
    fontWeight: "700",
    writingDirection: "rtl",
    textAlign: "right",
  },
  dutyStatusOn: { color: theme.okFg },
  dutyStatusOff: { color: theme.muted },
  dutyHint: {
    color: theme.muted,
    fontSize: 12,
    writingDirection: "rtl",
    textAlign: "right",
  },
  dutyError: {
    color: theme.dangerFg,
    fontSize: 12,
    writingDirection: "rtl",
    textAlign: "right",
  },
  navItem: {
    minHeight: 52,
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: theme.border,
    backgroundColor: theme.warmBg,
  },
  navIcon: {
    width: 36,
    height: 36,
    borderRadius: 12,
    backgroundColor: theme.surface,
    alignItems: "center",
    justifyContent: "center",
  },
  navLabel: {
    flex: 1,
    color: theme.text,
    fontSize: 15,
    fontWeight: "700",
    writingDirection: "rtl",
    textAlign: "right",
  },
  sidebarFooter: {
    paddingHorizontal: 16,
    paddingTop: 12,
    gap: 10,
    borderTopWidth: 1,
    borderTopColor: theme.border,
  },
  logoutButton: {
    width: "100%",
    minHeight: 48,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: theme.dangerBorder,
    backgroundColor: theme.dangerBg,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    paddingHorizontal: 12,
  },
  logoutText: {
    color: theme.dangerFg,
    fontSize: 15,
    fontWeight: "700",
    flexShrink: 0,
    textAlign: "center",
    writingDirection: "rtl",
  },
  versionText: {
    color: theme.muted,
    fontSize: 12,
    fontWeight: "600",
    writingDirection: "ltr",
    textAlign: "center",
  },
  profilePage: {
    paddingHorizontal: 20,
    paddingTop: 8,
    paddingBottom: 24,
    gap: 16,
    direction: "rtl",
    alignItems: "stretch",
  },
  pageTitle: {
    width: "100%",
    color: theme.text,
    fontSize: 24,
    fontWeight: "700",
    writingDirection: "rtl",
    textAlign: "right",
  },
  reportIntro: {
    width: "100%",
    color: theme.muted,
    fontSize: 14,
    lineHeight: 22,
    writingDirection: "rtl",
    textAlign: "right",
  },
  monthBar: {
    width: "100%",
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    borderRadius: 14,
    borderWidth: 1,
    borderColor: theme.border,
    backgroundColor: theme.surface,
    paddingHorizontal: 8,
    paddingVertical: 8,
  },
  monthBtn: {
    width: 40,
    height: 40,
    borderRadius: 12,
    alignItems: "center",
    justifyContent: "center",
  },
  monthBtnDisabled: { opacity: 0.35 },
  monthLabel: {
    color: theme.text,
    fontSize: 16,
    fontWeight: "700",
    writingDirection: "rtl",
    textAlign: "center",
  },
  reportGrid: {
    width: "100%",
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 10,
  },
  reportCard: {
    width: "48%",
    flexGrow: 1,
    minWidth: 140,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: theme.border,
    backgroundColor: theme.surface,
    paddingHorizontal: 14,
    paddingVertical: 14,
    gap: 6,
    overflow: "hidden",
  },
  reportCardFull: {
    width: "100%",
    minWidth: "100%",
    flexGrow: 0,
  },
  reportHero: {
    width: "100%",
    backgroundColor: theme.warmBg,
    borderColor: theme.warmBorder,
  },
  reportLabel: {
    color: theme.muted,
    fontSize: 13,
    writingDirection: "rtl",
    textAlign: "right",
  },
  reportValue: {
    color: theme.text,
    fontSize: 20,
    fontWeight: "700",
    writingDirection: "ltr",
    textAlign: "right",
  },
  addressCardValue: {
    color: theme.text,
    fontSize: 16,
    fontWeight: "700",
    writingDirection: "rtl",
    textAlign: "right",
  },
  reportHeroValue: {
    color: theme.primary,
    fontSize: 28,
    fontWeight: "800",
    writingDirection: "ltr",
    textAlign: "right",
  },
  profileHero: {
    width: "100%",
    alignItems: "flex-start",
    gap: 8,
    paddingVertical: 20,
    paddingHorizontal: 16,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: theme.border,
    backgroundColor: theme.warmBg,
  },
  profileAvatar: {
    width: 72,
    height: 72,
    borderRadius: 24,
    backgroundColor: theme.surface,
    alignItems: "center",
    justifyContent: "center",
  },
  profileHeroName: {
    width: "100%",
    color: theme.text,
    fontSize: 20,
    fontWeight: "700",
    writingDirection: "rtl",
    textAlign: "right",
  },
  profileHeroRoles: {
    width: "100%",
    color: theme.muted,
    fontSize: 14,
    writingDirection: "rtl",
    textAlign: "right",
  },
  profileFields: { gap: 10, width: "100%" },
  profileField: {
    width: "100%",
    borderRadius: 14,
    borderWidth: 1,
    borderColor: theme.border,
    backgroundColor: theme.surface,
    paddingHorizontal: 14,
    paddingVertical: 12,
    gap: 4,
    alignItems: "stretch",
  },
  fieldLabel: {
    width: "100%",
    color: theme.muted,
    fontSize: 12,
    fontWeight: "700",
    writingDirection: "rtl",
    textAlign: "right",
  },
  fieldValue: {
    width: "100%",
    color: theme.text,
    fontSize: 16,
    fontWeight: "600",
    writingDirection: "rtl",
    textAlign: "right",
  },
  ltrValue: {
    writingDirection: "ltr",
    textAlign: "right",
  },
  sectionHeading: {
    width: "100%",
    color: theme.text,
    fontSize: 15,
    fontWeight: "800",
    writingDirection: "rtl",
    textAlign: "right",
    marginTop: 4,
  },
  addressAddBtn: {
    alignSelf: "flex-start",
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingVertical: 8,
    paddingHorizontal: 12,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: theme.border,
    backgroundColor: theme.surface,
  },
  addressAddText: {
    color: theme.primary,
    fontSize: 14,
    fontWeight: "700",
    writingDirection: "rtl",
  },
  locationActions: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 8,
    alignItems: "center",
  },
  locationBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingVertical: 10,
    paddingHorizontal: 12,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: theme.border,
    backgroundColor: theme.surface,
  },
  locationBtnText: {
    color: theme.primary,
    fontSize: 13,
    fontWeight: "700",
    writingDirection: "rtl",
  },
  locationCoords: {
    color: theme.text,
    fontSize: 13,
    fontWeight: "700",
    writingDirection: "ltr",
    textAlign: "left",
  },
  customerFilterRow: {
    width: "100%",
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 8,
  },
  customerFilterChip: {
    borderRadius: 999,
    borderWidth: 1,
    borderColor: theme.border,
    backgroundColor: theme.surface,
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  customerFilterChipOn: {
    backgroundColor: theme.warmBg,
    borderColor: theme.primary,
  },
  customerFilterText: {
    color: theme.muted,
    fontSize: 13,
    fontWeight: "700",
    writingDirection: "rtl",
  },
  customerFilterTextOn: { color: theme.primary },
  orderHistoryCard: {
    gap: 8,
  },
  orderHistoryHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8,
    width: "100%",
  },
  orderHistoryStatus: {
    flex: 1,
    color: theme.primary,
    fontSize: 14,
    fontWeight: "700",
    writingDirection: "rtl",
    textAlign: "right",
  },
  orderHistoryCode: {
    color: theme.muted,
    fontSize: 12,
    fontWeight: "700",
    writingDirection: "ltr",
    flexShrink: 0,
  },
  orderHistorySummary: {
    width: "100%",
    color: theme.text,
    fontSize: 16,
    fontWeight: "700",
    writingDirection: "rtl",
    textAlign: "right",
  },
  orderHistoryFooter: {
    marginTop: 2,
    width: "100%",
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8,
  },
  orderHistoryTotal: {
    color: theme.primary,
    fontSize: 15,
    fontWeight: "800",
    writingDirection: "rtl",
  },
  orderHistoryOpenHint: {
    color: theme.muted,
    fontSize: 12,
    fontWeight: "700",
    writingDirection: "rtl",
  },
  historyList: {
    flex: 1,
  },
  historyHeader: {
    width: "100%",
    gap: 8,
  },
  historyMoneyRow: {
    width: "100%",
    flexDirection: "row",
    justifyContent: "space-between",
    gap: 8,
  },
  historyFooter: {
    width: "100%",
    alignItems: "center",
    gap: 8,
    paddingVertical: 8,
  },
  orderDetailStack: {
    width: "100%",
    gap: 12,
  },
  timelineList: {
    width: "100%",
    gap: 0,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: theme.border,
    backgroundColor: theme.surface,
    overflow: "hidden",
  },
  timelineRow: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 12,
    paddingHorizontal: 14,
    paddingVertical: 12,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: theme.border,
  },
  timelineDot: {
    width: 12,
    height: 12,
    borderRadius: 6,
    marginTop: 4,
    backgroundColor: theme.warmBorder,
  },
  timelineDotDone: {
    backgroundColor: theme.okFg,
  },
  timelineDotCancel: {
    backgroundColor: theme.dangerStrong,
  },
  timelineBody: {
    flex: 1,
    gap: 2,
  },
  timelineTitle: {
    color: theme.text,
    fontSize: 14,
    fontWeight: "700",
    writingDirection: "rtl",
    textAlign: "right",
  },
  timelineMeta: {
    color: theme.muted,
    fontSize: 12,
    writingDirection: "rtl",
    textAlign: "right",
  },
  addressActions: {
    marginTop: 12,
    width: "100%",
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 8,
    justifyContent: "flex-start",
  },
  addressActionBtn: {
    minHeight: 40,
    paddingHorizontal: 12,
    borderRadius: 12,
    borderWidth: 1,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
    flexGrow: 1,
    flexBasis: "40%",
    maxWidth: "100%",
  },
  addressActionEditBtn: {
    borderColor: theme.warmBorder,
    backgroundColor: theme.warmBg,
  },
  addressActionDeleteBtn: {
    borderColor: theme.dangerBorder,
    backgroundColor: theme.dangerBg,
  },
  addressActionEdit: {
    color: theme.primary,
    fontSize: 13,
    fontWeight: "700",
    writingDirection: "rtl",
  },
  addressActionDelete: {
    color: theme.dangerFg,
    fontSize: 13,
    fontWeight: "700",
    writingDirection: "rtl",
  },
  addressModalScreen: {
    flex: 1,
    backgroundColor: theme.background,
    direction: "rtl",
  },
  addressModalScroll: {
    flex: 1,
  },
  addressModalHeader: {
    paddingHorizontal: 20,
    paddingBottom: 12,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 12,
    borderBottomWidth: 1,
    borderBottomColor: theme.border,
    backgroundColor: theme.surface,
  },
  addressModalTitle: {
    flex: 1,
    color: theme.text,
    fontSize: 18,
    fontWeight: "700",
    writingDirection: "rtl",
    textAlign: "right",
  },
  addressModalBody: {
    flexGrow: 1,
    padding: 20,
    gap: 10,
  },
  addressFieldLabel: {
    color: theme.text,
    fontSize: 13,
    fontWeight: "700",
    writingDirection: "rtl",
    textAlign: "right",
    marginTop: 4,
  },
  locationHelp: {
    color: theme.muted,
    fontSize: 12,
    lineHeight: 18,
    writingDirection: "rtl",
    textAlign: "right",
  },
  locationLinkField: {
    minHeight: 96,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: theme.border,
    backgroundColor: theme.surfaceMuted,
    paddingHorizontal: 12,
    color: theme.text,
    writingDirection: "ltr",
    textAlign: "left",
    textAlignVertical: "top",
  },
  locationOk: {
    color: theme.okFg,
    fontSize: 13,
    fontWeight: "600",
    writingDirection: "rtl",
    textAlign: "right",
  },
  locationWarn: {
    color: theme.dangerFg,
    fontSize: 13,
    fontWeight: "600",
    writingDirection: "rtl",
    textAlign: "right",
  },
  addressTextarea: {
    minHeight: 100,
    height: undefined,
    textAlignVertical: "top",
  },
  addressDefaultRow: {
    marginTop: 8,
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
  },
  addressDefaultLabel: {
    flex: 1,
    color: theme.text,
    fontSize: 14,
    fontWeight: "600",
    writingDirection: "rtl",
    textAlign: "right",
  },
  addressSaveBtn: {
    marginTop: 12,
    minHeight: 48,
    borderRadius: 12,
    backgroundColor: theme.primaryButton,
    alignItems: "center",
    justifyContent: "center",
  },
  addressSaveBusy: { opacity: 0.75 },
  addressSaveText: {
    color: theme.onPrimary,
    fontSize: 16,
    fontWeight: "700",
    textAlign: "center",
    textAlignVertical: "center",
    lineHeight: 22,
  },
  confirmScrim: {
    flex: 1,
    direction: "rtl",
    backgroundColor: theme.scrim,
    alignItems: "center",
    justifyContent: "center",
    padding: 24,
  },
  confirmCard: {
    width: "100%",
    direction: "rtl",
    maxWidth: 360,
    borderRadius: 16,
    backgroundColor: theme.surface,
    padding: 20,
    gap: 12,
    borderWidth: 1,
    borderColor: theme.border,
  },
  confirmTitle: {
    color: theme.text,
    fontSize: 18,
    fontWeight: "700",
    writingDirection: "rtl",
    textAlign: "right",
  },
  confirmMessage: {
    color: theme.muted,
    fontSize: 14,
    lineHeight: 22,
    writingDirection: "rtl",
    textAlign: "right",
  },
  confirmActions: {
    marginTop: 4,
    flexDirection: "row",
    gap: 10,
  },
  confirmDanger: {
    flex: 1,
    minHeight: 44,
    borderRadius: 12,
    backgroundColor: theme.dangerStrong,
    alignItems: "center",
    justifyContent: "center",
  },
  confirmDangerText: {
    color: theme.onPrimary,
    fontWeight: "700",
    fontSize: 15,
    textAlign: "center",
    flexShrink: 0,
  },
  confirmQuiet: {
    flex: 1,
    minHeight: 44,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: theme.border,
    backgroundColor: theme.background,
    alignItems: "center",
    justifyContent: "center",
  },
  confirmQuietText: {
    color: theme.text,
    fontWeight: "700",
    textAlign: "center",
    flexShrink: 0,
    fontSize: 15,
  },
}));
