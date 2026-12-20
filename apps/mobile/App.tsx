import {
  ACTIVE_ORDER_STATUSES,
  CAPTAIN_ORDER_STATUSES,
  ORDER_STATUSES,
  ORDER_STATUS_LABELS,
  workspaceFor,
  type CaptainOrderStats,
  type CaptainProfileView,
  type OrderDetail,
  type OrderPreview,
  type OrderStatus,
} from "@delivery/shared";
import { Ionicons } from "@expo/vector-icons";
import { io } from "socket.io-client";
import { StatusBar } from "expo-status-bar";
import {
  useEffect,
  useRef,
  useState,
  type ReactNode,
  type RefObject,
} from "react";
import {
  ActivityIndicator,
  Animated,
  AppState,
  Dimensions,
  Easing,
  Image,
  Keyboard,
  KeyboardAvoidingView,
  Linking,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  View,
  type KeyboardEvent,
} from "react-native";
import {
  SafeAreaProvider,
  SafeAreaView,
  useSafeAreaInsets,
} from "react-native-safe-area-context";
import { playNewOrderAlert, startPurchaseRing, stopPurchaseRing } from "./alerts";
import { useCaptainLocation } from "./captain-location";
import { apiFetch } from "./api";
import { ForceUpdateGate, OptionalUpdateBanner } from "./app-update";
import logo from "./assets/logo1.png";
import { AppChrome, useChromeNav } from "./chrome";
import { listenForPurchaseEdits, usePushRegistration } from "./push";
import { ButtonSpinner, ScreenPlaceholder } from "./loading";
import {
  googleMapsDirectionsUrl,
  pointFromCoords,
} from "./parse-location";
import { RtlHost } from "./rtl";
import {
  apiUrl,
  appRequestHeaders,
  appVersion,
  endSession,
  peekSession,
  readSession,
  restoreSession,
  rotate,
  saveSession,
  type Session,
} from "./session";
import { createStyles, useTheme } from "./theme";
import {
  Text,
  TextInput,
  useAppFonts,
  type TextInputRef,
} from "./typography";

export default function App() {
  const theme = useTheme();
  const styles = useStyles();
  const [fontsLoaded, fontError] = useAppFonts();
  const [session, setSession] = useState<Session | null>(null);
  const [booting, setBooting] = useState(true);

  useEffect(() => {
    let active = true;
    void restoreSession().then((next) => {
      if (!active) {
        return;
      }
      setSession(next);
      setBooting(false);
    });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (!session) {
      return;
    }
    function renew() {
      const latest = peekSession() ?? session;
      if (!latest) {
        return;
      }
      void rotate(latest.refreshToken).then((result) => {
        if (result.status === "ok") {
          setSession(result.session);
        } else if (result.status === "revoked") {
          setSession(null);
        }
      });
    }
    const expiresAt = new Date(session.accessExpiresAt).getTime();
    const delay = Number.isFinite(expiresAt)
      ? Math.max(expiresAt - Date.now() - 30_000, 0)
      : 0;
    const timer = setTimeout(renew, delay);
    const subscription = AppState.addEventListener("change", (state) => {
      if (state !== "active") {
        return;
      }
      const latest = peekSession() ?? session;
      if (!latest) {
        return;
      }
      const remaining =
        new Date(latest.accessExpiresAt).getTime() - Date.now();
      if (remaining < 60_000) {
        renew();
      }
    });
    return () => {
      clearTimeout(timer);
      subscription.remove();
    };
  }, [session]);

  if ((!fontsLoaded && !fontError) || booting) {
  return (
      <SafeAreaProvider>
        <RtlHost style={styles.safe}>
          <SafeAreaView style={styles.boot} edges={["top", "bottom"]}>
      <StatusBar style="light" backgroundColor={theme.brandBg} />
            <ActivityIndicator color={theme.primary} />
          </SafeAreaView>
        </RtlHost>
      </SafeAreaProvider>
    );
  }

  return (
    <SafeAreaProvider>
      <RtlHost style={styles.safe}>
        <StatusBar
          style={session ? (theme.mode === "dark" ? "light" : "dark") : "light"}
          backgroundColor={session ? theme.background : theme.brandBg}
        />
        <ForceUpdateGate />
        {session ? (
          <View style={styles.safe}>
            <View style={styles.safe}>
          <SignedIn
            session={session}
            onSession={setSession}
            onLogout={() => {
              void endSession(session).finally(() => {
                setSession(null);
              });
            }}
          />
            </View>
            <OptionalUpdateBanner />
          </View>
        ) : (
          <SafeAreaView style={styles.safe} edges={["top", "bottom"]}>
            <Login
              onSuccess={(next) => {
                setSession(next);
              }}
            />
          </SafeAreaView>
        )}
      </RtlHost>
    </SafeAreaProvider>
  );
}

function Login({ onSuccess }: { onSuccess: (session: Session) => void }) {
  const theme = useTheme();
  const styles = useStyles();
  const [phone, setPhone] = useState("");
  const [password, setPassword] = useState("");
  const [visible, setVisible] = useState(false);
  const [phoneError, setPhoneError] = useState("");
  const [passwordError, setPasswordError] = useState("");
  const [formError, setFormError] = useState("");
  const [pending, setPending] = useState(false);
  const [activeField, setActiveField] = useState<"phone" | "password" | null>(
    null,
  );
  const [keyboardInset, setKeyboardInset] = useState(0);
  const scrollRef = useRef<ScrollView>(null);
  const scrollY = useRef(0);
  const windowBeforeKeyboard = useRef(Dimensions.get("window").height);
  const keyboardTop = useRef(Dimensions.get("window").height);
  const focused = useRef<"phone" | "password" | null>(null);
  const phoneField = useRef<View>(null);
  const passwordField = useRef<View>(null);
  const passwordInput = useRef<TextInputRef>(null);

  function lift() {
    const node =
      focused.current === "password"
        ? passwordField.current
        : phoneField.current;
    node?.measureInWindow((_x, y, _width, height) => {
      const overlap = y + height + 20 - keyboardTop.current;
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
      setActiveField(null);
      focused.current = null;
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

  useEffect(() => {
    if (keyboardInset === 0) {
      return;
    }
    const frame = requestAnimationFrame(lift);
    return () => cancelAnimationFrame(frame);
  }, [keyboardInset]);

  async function submit() {
    const nextPhone = phone.trim().length === 0 ? "أدخل رقم الهاتف" : "";
    const nextPassword = password.length === 0 ? "أدخل كلمة المرور" : "";
    if (nextPhone || nextPassword) {
      setPhoneError(nextPhone);
      setPasswordError(nextPassword);
      setFormError("");
      return;
    }
    setPending(true);
    setPhoneError("");
    setPasswordError("");
    setFormError("");
    try {
      const response = await fetch(`${apiUrl()}/auth/login`, {
        method: "POST",
        headers: appRequestHeaders({ "content-type": "application/json" }),
        body: JSON.stringify({
          phone,
          password,
          platform:
            Platform.OS === "ios" || Platform.OS === "android"
              ? Platform.OS
              : "web",
        }),
      });
      const body: unknown = await response.json().catch(() => null);
      if (!response.ok) {
        setFormError(messageOf(body, "تعذر تسجيل الدخول"));
        setPending(false);
        return;
      }
      const session = readSession(body);
      if (!session) {
        setFormError("تعذر قراءة الجلسة");
        setPending(false);
        return;
      }
      await saveSession(session);
      onSuccess(session);
    } catch {
      setFormError("تعذر الاتصال بالخادم");
      setPending(false);
    }
  }

  const typing = keyboardInset > 0 || activeField !== null;

  return (
    <KeyboardAvoidingView
      style={styles.loginScreen}
      behavior={Platform.OS === "ios" ? "padding" : undefined}
    >
      <ScrollView
        ref={scrollRef}
        style={styles.loginScreen}
        contentContainerStyle={[
          styles.loginBody,
          keyboardInset > 0 ? { paddingBottom: keyboardInset + 24 } : null,
        ]}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
        scrollEventThrottle={16}
        onScroll={(event) => {
          scrollY.current = event.nativeEvent.contentOffset.y;
        }}
      >
        {typing ? null : (
          <View
            style={styles.scene}
            accessibilityElementsHidden
            importantForAccessibility="no-hide-descendants"
          >
            <View style={styles.sun} />
            <View style={styles.horizon} />
            <View style={styles.ridge} />
            <View style={styles.road} />
            <View style={styles.lane} />
          </View>
        )}
        <View style={styles.loginSheet}>
        <Text style={styles.wordmark} accessibilityLabel="DELIVERY BRO">
          DELIVERY <Text style={styles.wordmarkBro}>BRO</Text>
        </Text>
        <Text style={styles.loginTitle}>دخول الموظفين</Text>
        <Text style={styles.loginLede}>
          حسابات الشركة. ادخل برقم الهاتف.
        </Text> 
        {formError.length > 0 ? (
          <Text style={styles.error} accessibilityRole="alert">
            {formError}
          </Text>
        ) : null}
        <View ref={phoneField} collapsable={false}>
          <Text style={styles.label}>رقم الهاتف</Text>
          <TextInput
            value={phone}
            onChangeText={(value) => {
              setPhone(value);
              setPhoneError("");
            }}
            onFocus={() => {
              focused.current = "phone";
              setActiveField("phone");
              requestAnimationFrame(lift);
            }}
            autoCapitalize="none"
            autoCorrect={false}
            autoComplete="tel"
            textContentType="telephoneNumber"
            keyboardType="phone-pad"
            returnKeyType="next"
            blurOnSubmit={false}
            onSubmitEditing={() => passwordInput.current?.focus()}
            textAlign="left"
            editable={!pending}
            selectionColor={theme.primary}
            cursorColor={theme.primary}
            style={[
              styles.input,
              activeField === "phone" ? styles.inputFocused : null,
              phoneError ? styles.inputInvalid : null,
            ]}
            accessibilityLabel="رقم الهاتف"
          />
        </View>
        {phoneError.length > 0 ? (
          <Text style={styles.fieldError} accessibilityRole="alert">
            {phoneError}
          </Text>
        ) : null}
        <View ref={passwordField} collapsable={false}>
          <Text style={styles.label}>كلمة المرور</Text>
          <View>
            <TextInput
              ref={passwordInput}
              value={password}
              onChangeText={(value) => {
                setPassword(value);
                setPasswordError("");
              }}
              onFocus={() => {
                focused.current = "password";
                setActiveField("password");
                requestAnimationFrame(lift);
              }}
              onSubmitEditing={() => {
                void submit();
              }}
              secureTextEntry={!visible}
              autoComplete="current-password"
              textContentType="password"
              returnKeyType="done"
              textAlign="left"
              editable={!pending}
              selectionColor={theme.primary}
              cursorColor={theme.primary}
              style={[
                styles.input,
                styles.passwordInput,
                activeField === "password" ? styles.inputFocused : null,
                passwordError ? styles.inputInvalid : null,
              ]}
              accessibilityLabel="كلمة المرور"
            />
            <Pressable
              style={styles.toggle}
              hitSlop={8}
              onPress={() => setVisible((current) => !current)}
              accessibilityRole="button"
              accessibilityLabel={
                visible ? "إخفاء كلمة المرور" : "إظهار كلمة المرور"
              }
            >
              <Ionicons
              name={visible ? "eye-off-outline" : "eye-outline"}
              size={22}
              color={theme.muted}
            />
            </Pressable>
          </View>
        </View>
        {passwordError.length > 0 ? (
          <Text style={styles.fieldError} accessibilityRole="alert">
            {passwordError}
          </Text>
        ) : null}
        <Pressable
          style={({ pressed }) => [
            styles.button,
            pressed && !pending ? styles.buttonPressed : null,
            pending ? styles.buttonBusy : null,
          ]}
          onPress={() => {
            void submit();
          }}
          disabled={pending}
          accessibilityRole="button"
          accessibilityState={{ busy: pending, disabled: pending }}
        >
          {pending ? (
            <ActivityIndicator color={theme.onPrimary} />
          ) : (
            <Text style={styles.buttonText}>تسجيل الدخول</Text>
          )}
        </Pressable>
        <Text style={styles.loginNote}>
          الحساب من المدير. لا يوجد تسجيل عام.
        </Text>
        </View>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

function AdminWorkspace({
  session,
  onLogout,
  onSession,
}: {
  session: Session;
  onLogout: () => void;
  onSession: (session: Session) => void;
}) {
  const theme = useTheme();
  const styles = useStyles();
  const [Shell, setShell] = useState<
    typeof import("./controller").ControllerShell | null
  >(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let active = true;
    void import("./controller")
      .then((mod) => {
        if (active) {
          setShell(() => mod.ControllerShell);
        }
      })
      .catch(() => {
        if (active) {
          setFailed(true);
        }
      });
    return () => {
      active = false;
    };
  }, []);

  if (failed) {
    return (
      <View style={styles.boot}>
        <Text style={styles.title}>تعذر فتح لوحة المنسق</Text>
      </View>
    );
  }
  if (!Shell) {
    return (
      <View style={styles.boot}>
        <ActivityIndicator color={theme.primary} />
      </View>
    );
  }
  return (
    <Shell session={session} onLogout={onLogout} onSession={onSession} />
  );
}

function SignedIn({
  session,
  onLogout,
  onSession,
}: {
  session: Session;
  onLogout: () => void;
  onSession: (session: Session) => void;
}) {
  const styles = useStyles();
  usePushRegistration(session, onSession);
  const workspace = workspaceFor(session.user.roles);
  const captain = session.user.roles.includes("CAPTAIN");
  if (captain) {
    return (
      <CaptainShell session={session} onLogout={onLogout} onSession={onSession} />
    );
  }
  if (workspace === "admin") {
    return (
      <AdminWorkspace
        session={session}
        onLogout={onLogout}
        onSession={onSession}
      />
    );
  }
  return (
    <ScrollView contentContainerStyle={styles.home}>
      <Image
        source={logo}
        style={styles.logo}
        accessibilityLabel="DELIVERY BRO"
      />
      <Text style={styles.title}>{session.user.displayName}</Text>
      <Text style={styles.body}>لا تتوفر مساحة عمل لهذه الجلسة.</Text>
      <Pressable
        style={styles.quiet}
        onPress={onLogout}
        accessibilityRole="button"
      >
        <Text style={styles.quietText}>تسجيل الخروج</Text>
      </Pressable>
    </ScrollView>
  );
}

function CaptainShell({
  session,
  onLogout,
  onSession,
}: {
  session: Session;
  onLogout: () => void;
  onSession: (session: Session) => void;
}) {
  const styles = useStyles();
  const [tab, setTab] = useState<"home" | "room" | "mine">("home");
  const tabRef = useRef<"home" | "room" | "mine">("home");
  tabRef.current = tab;
  const [pulse, setPulse] = useState(0);
  const [roomEntry, setRoomEntry] = useState(0);
  const [roomBadge, setRoomBadge] = useState(0);
  const unseenRoomIds = useRef(new Set<string>());
  const [editedPurchaseIds, setEditedPurchaseIds] = useState<
    Record<string, true>
  >({});
  const [focusMineOrderId, setFocusMineOrderId] = useState<string | null>(null);
  const [arrival, setArrival] = useState<OrderPreview | null>(null);
  const [profile, setProfile] = useState<CaptainProfileView | null>(null);
  const [dutyPending, setDutyPending] = useState(false);
  const [dutyError, setDutyError] = useState("");
  const [notices, setNotices] = useState<OrderNotice[]>([]);
  const patchRef = useRef<(patch: MinePatch) => void>(() => undefined);
  const locationGate = useCaptainLocation(session, onSession);

  function markPurchaseEdited(orderId: string) {
    setEditedPurchaseIds((current) =>
      current[orderId] ? current : { ...current, [orderId]: true },
    );
  }

  function clearPurchaseEdited(orderId: string) {
    setEditedPurchaseIds((current) => {
      if (!current[orderId]) {
        return current;
      }
      const next = { ...current };
      delete next[orderId];
      return next;
    });
    void apiFetch(
      session,
      `/notifications/purchase-notices/${orderId}/seen`,
      { method: "POST" },
      onSession,
    );
  }

  const purchasePending = Object.keys(editedPurchaseIds).length > 0;
  useEffect(() => {
    if (!purchasePending) {
      stopPurchaseRing();
      return;
    }
    startPurchaseRing();
    return () => {
      stopPurchaseRing();
    };
  }, [purchasePending]);

  useEffect(() => {
    let active = true;
    void apiFetch(
      session,
      "/notifications/purchase-notices",
      { method: "GET" },
      onSession,
    ).then(async (response) => {
      if (!active || !response?.ok) {
        return;
      }
      const body: unknown = await response.json();
      const rows =
        body &&
        typeof body === "object" &&
        "notices" in body &&
        Array.isArray(body.notices)
          ? body.notices
          : [];
      const notices = rows.flatMap((row) => {
        if (!row || typeof row !== "object" || !("orderId" in row)) {
          return [];
        }
        const orderId = "orderId" in row && typeof row.orderId === "string" ? row.orderId : "";
        const code = "code" in row && typeof row.code === "string" ? row.code : "";
        const customerName =
          "customerName" in row && typeof row.customerName === "string"
            ? row.customerName
            : null;
        if (!orderId) {
          return [];
        }
        return [{ orderId, code, customerName }];
      });
      if (notices.length === 0) {
        return;
      }
      setEditedPurchaseIds((current) => {
        const next = { ...current };
        for (const notice of notices) {
          next[notice.orderId] = true;
        }
        return next;
      });
      setNotices((current) => {
        const incoming = notices
          .filter((notice) => !current.some((item) => item.orderId === notice.orderId))
          .map((notice) => ({
            orderId: notice.orderId,
            code: notice.code,
            customerName: notice.customerName,
            text: "عُدّلت المشتريات.",
            kind: "purchases" as const,
          }));
        return [...incoming, ...current].slice(0, 3);
      });
    });
    return () => {
      active = false;
    };
  }, [session, onSession]);

  useEffect(() => {
    return listenForPurchaseEdits({
      onReceived: markPurchaseEdited,
      onOpened: (orderId) => {
        markPurchaseEdited(orderId);
        setTab("mine");
        setFocusMineOrderId(orderId);
      },
    });
  }, []);

  useLiveOrders(
    session,
    () => setPulse((value) => value + 1),
    (notice) => {
      if (notice.kind === "purchases") {
        markPurchaseEdited(notice.orderId);
      }
      setNotices((current) =>
        [notice, ...current.filter((item) => item.orderId !== notice.orderId)].slice(0, 3),
      );
    },
    (preview) => {
      playNewOrderAlert();
      if (tabRef.current !== "room") {
        unseenRoomIds.current.add(preview.orderId);
        setRoomBadge(unseenRoomIds.current.size);
      }
      setArrival(preview);
      setPulse((value) => value + 1);
    },
    (patch) => patchRef.current(patch),
  );

  useEffect(() => {
    let active = true;
    void apiFetch(session, "/captains/me", { method: "GET" }, onSession).then(
      async (response) => {
        if (!active || !response?.ok) {
          return;
        }
        const body: unknown = await response.json();
        if (
          body &&
          typeof body === "object" &&
          "captain" in body &&
          body.captain &&
          typeof body.captain === "object" &&
          "availability" in body.captain &&
          "status" in body.captain
        ) {
          setProfile(body.captain as CaptainProfileView);
          setDutyError("");
        }
      },
    );
    return () => {
      active = false;
    };
  }, [session, onSession, pulse]);

  async function setAvailability(nextAvailable: boolean) {
    setDutyPending(true);
    setDutyError("");
    const response = await apiFetch(
      session,
      "/captains/me/availability",
      {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          availability: nextAvailable ? "AVAILABLE" : "UNAVAILABLE",
        }),
      },
      onSession,
    );
    setDutyPending(false);
    const body: unknown = await response?.json().catch(() => null);
    if (!response?.ok) {
      setDutyError(messageOf(body));
      return;
    }
    if (
      body &&
      typeof body === "object" &&
      "captain" in body &&
      body.captain &&
      typeof body.captain === "object"
    ) {
      setProfile(body.captain as CaptainProfileView);
    }
  }

  function adjustActiveOrders(delta: number) {
    setProfile((current) =>
      current
        ? {
            ...current,
            activeOrderCount: Math.max(0, current.activeOrderCount + delta),
          }
        : current,
    );
    setPulse((value) => value + 1);
  }

  const canClaim =
    profile?.availability === "AVAILABLE" && profile.status === "ACTIVE";
  const dutyStatusLabel =
    !profile
      ? "جاري التحميل"
      : profile.status !== "ACTIVE"
        ? "متوقف عن العمل"
        : profile.availability === "AVAILABLE"
          ? "نشط"
          : "متوقف عن العمل";

  const scrollRef = useRef<ScrollView>(null);
  const scrollY = useRef(0);
  const keyboardTop = useRef(Dimensions.get("window").height);
  const windowBeforeKeyboard = useRef(Dimensions.get("window").height);
  const focusedPrice = useRef<View | null>(null);
  const [keyboardInset, setKeyboardInset] = useState(0);

  function liftPrice() {
    focusedPrice.current?.measureInWindow((_x, y, _w, height) => {
      const topSafe = 96;
      if (y < topSafe) {
        scrollRef.current?.scrollTo({
          y: Math.max(0, scrollY.current - (topSafe - y)),
          animated: true,
        });
        return;
      }
      // Keep the focused purchase field clearly above the keyboard + dock.
      const overlap = y + height + 96 - keyboardTop.current;
      if (overlap > 0) {
        scrollRef.current?.scrollTo({
          y: Math.max(0, scrollY.current + overlap),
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
      focusedPrice.current = null;
    }
    const show = Keyboard.addListener(
      Platform.OS === "ios" ? "keyboardWillShow" : "keyboardDidShow",
      onShow,
    );
    const shown = Keyboard.addListener("keyboardDidShow", (event) => {
      keyboardTop.current = event.endCoordinates.screenY;
      requestAnimationFrame(liftPrice);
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
    const frame = requestAnimationFrame(liftPrice);
    return () => cancelAnimationFrame(frame);
  }, [keyboardInset]);

  return (
    <>
    <AppChrome
      session={session}
      onLogout={onLogout}
      onSession={onSession}
      duty={{
        available: profile?.availability === "AVAILABLE",
        statusLabel: dutyStatusLabel,
        pending: dutyPending,
        disabled: !profile || profile.status !== "ACTIVE",
        error: dutyError,
        onToggle: (next) => {
          void setAvailability(next);
        },
      }}
    >
      <CaptainMain
        notices={notices}
        onDismissNotice={(orderId) => {
          setNotices((current) =>
            current.filter((item) => item.orderId !== orderId),
          );
          setPulse((value) => value + 1);
          setFocusMineOrderId(orderId);
          setTab("mine");
        }}
        scrollRef={scrollRef}
        keyboardInset={keyboardInset}
        onScrollY={(y) => {
          scrollY.current = y;
        }}
        tab={tab}
        session={session}
        onSession={onSession}
        canClaim={canClaim}
        pulse={pulse}
        patchRef={patchRef}
        roomEntry={roomEntry}
        arrival={arrival}
        editedPurchaseIds={editedPurchaseIds}
        focusMineOrderId={focusMineOrderId}
        onFocusMineOrderHandled={() => setFocusMineOrderId(null)}
        onViewEditedOrder={clearPurchaseEdited}
        onClaimed={() => {
          adjustActiveOrders(1);
          setTab("mine");
        }}
        onActiveOrderSettled={() => adjustActiveOrders(-1)}
        onPriceFocus={(node) => {
          focusedPrice.current = node;
          requestAnimationFrame(liftPrice);
          setTimeout(liftPrice, 80);
          setTimeout(liftPrice, 220);
        }}
        roomBadge={roomBadge}
        activeOrders={(profile?.activeOrderCount ?? 0) > 0}
        onHome={() => setTab("home")}
        onRoom={() => {
          unseenRoomIds.current.clear();
          setRoomBadge(0);
          if (tabRef.current === "room") {
            setRoomEntry((value) => value + 1);
            return;
          }
          setTab("room");
        }}
        onMine={() => setTab("mine")}
      />
    </AppChrome>
    <Modal
      visible={!locationGate.gate.ok}
      animationType="fade"
      onRequestClose={() => undefined}
    >
      <RtlHost style={styles.locationGate}>
        <Text style={styles.locationGateTitle}>
          {locationGate.gate.ok ? "" : locationGate.gate.title}
        </Text>
        <Text style={styles.locationGateMessage}>
          {locationGate.gate.ok ? "" : locationGate.gate.message}
        </Text>
        {!locationGate.gate.ok && locationGate.gate.action !== "wait" ? (
          <Pressable
            style={styles.cardAction}
            onPress={locationGate.act}
            accessibilityRole="button"
          >
            <Text style={styles.buttonText}>
              {locationGate.gate.action === "settings"
                ? "فتح الإعدادات"
                : "السماح بالموقع الدقيق"}
            </Text>
          </Pressable>
        ) : null}
        <Pressable
          style={styles.quiet}
          onPress={onLogout}
          accessibilityRole="button"
        >
          <Text style={styles.quietText}>تسجيل الخروج</Text>
        </Pressable>
      </RtlHost>
    </Modal>
    </>
  );
}

function CaptainMain({
  notices,
  onDismissNotice,
  scrollRef,
  keyboardInset,
  onScrollY,
  tab,
  session,
  onSession,
  canClaim,
  pulse,
  patchRef,
  roomEntry,
  arrival,
  editedPurchaseIds,
  focusMineOrderId,
  onFocusMineOrderHandled,
  onViewEditedOrder,
  onClaimed,
  onActiveOrderSettled,
  onPriceFocus,
  roomBadge,
  activeOrders,
  onHome,
  onRoom,
  onMine,
}: {
  notices: OrderNotice[];
  onDismissNotice: (orderId: string) => void;
  scrollRef: RefObject<ScrollView | null>;
  keyboardInset: number;
  onScrollY: (y: number) => void;
  tab: "home" | "room" | "mine";
  session: Session;
  onSession: (session: Session) => void;
  canClaim: boolean;
  pulse: number;
  patchRef: { current: (patch: MinePatch) => void };
  roomEntry: number;
  arrival: OrderPreview | null;
  editedPurchaseIds: Record<string, true>;
  focusMineOrderId: string | null;
  onFocusMineOrderHandled: () => void;
  onViewEditedOrder: (orderId: string) => void;
  onClaimed: () => void;
  onActiveOrderSettled: () => void;
  onPriceFocus: (node: View) => void;
  roomBadge: number;
  activeOrders: boolean;
  onHome: () => void;
  onRoom: () => void;
  onMine: () => void;
}) {
  const styles = useStyles();
  const { chromeScreen } = useChromeNav();
  const showMain = chromeScreen === "main";
  return (
    <KeyboardAvoidingView
      style={styles.captainScreen}
      behavior={Platform.OS === "ios" ? "padding" : undefined}
      keyboardVerticalOffset={Platform.OS === "ios" ? 12 : 0}
    >
      <View
        style={[styles.captainMainPane, showMain ? null : styles.chromeHidden]}
        pointerEvents={showMain ? "auto" : "none"}
        importantForAccessibility={showMain ? "auto" : "no-hide-descendants"}
      >
        {notices.length > 0 ? (
          <View style={styles.noticeList}>
            {notices.map((notice) => (
              <Pressable
                key={notice.orderId}
                style={styles.notice}
                onPress={() => onDismissNotice(notice.orderId)}
                accessibilityRole="button"
              >
                <Text style={styles.noticeTitle}>
                  {notice.kind === "purchases"
                    ? `تحديث مشتريات ${notice.customerName?.trim() || "الزبون"}`
                    : `تحديث على الطلب ${notice.code}`}
                </Text>
                <Text style={styles.noticeBody}>
                  {notice.kind === "purchases"
                    ? `${notice.text} اضغط بعد الاطلاع لإيقاف الرنين.`
                    : notice.text}
                </Text>
              </Pressable>
            ))}
          </View>
        ) : null}
        <CaptainScroll
          scrollRef={scrollRef}
          keyboardInset={keyboardInset}
          onScrollY={onScrollY}
        >
          {tab === "home" ? (
            <CaptainDuty session={session} onSession={onSession} />
          ) : null}
          {tab === "room" || tab === "mine" ? (
            <CaptainOrders
              scope={tab}
              session={session}
              onSession={onSession}
              canClaim={canClaim}
              pulse={pulse}
              patchRef={patchRef}
              roomEntry={roomEntry}
              arrival={arrival}
              editedPurchaseIds={editedPurchaseIds}
              focusMineOrderId={focusMineOrderId}
              onFocusMineOrderHandled={onFocusMineOrderHandled}
              onViewEditedOrder={onViewEditedOrder}
              onClaimed={onClaimed}
              onActiveOrderSettled={onActiveOrderSettled}
              onPriceFocus={onPriceFocus}
            />
          ) : null}
        </CaptainScroll>
      </View>
      <CaptainDock
        tab={tab}
        roomBadge={roomBadge}
        activeOrders={activeOrders}
        onHome={onHome}
        onRoom={onRoom}
        onMine={onMine}
      />
    </KeyboardAvoidingView>
  );
}

function CaptainScroll({
  scrollRef,
  keyboardInset,
  onScrollY,
  children,
}: {
  scrollRef: RefObject<ScrollView | null>;
  keyboardInset: number;
  onScrollY: (y: number) => void;
  children: ReactNode;
}) {
  const styles = useStyles();
  const insets = useSafeAreaInsets();
  const dockPad = 96 + Math.max(insets.bottom, 8);
  return (
    <ScrollView
      ref={scrollRef}
      contentContainerStyle={[
        styles.home,
        styles.captainHome,
        {
          paddingBottom:
            keyboardInset > 0 ? keyboardInset + 180 : dockPad,
        },
      ]}
      keyboardShouldPersistTaps="handled"
      keyboardDismissMode="on-drag"
      scrollEventThrottle={16}
      onScroll={(event) => {
        onScrollY(event.nativeEvent.contentOffset.y);
      }}
    >
      {children}
    </ScrollView>
  );
}

function DockPulseRings({ active }: { active: boolean }) {
  const styles = useStyles();
  const waves = useRef([
    new Animated.Value(0),
    new Animated.Value(0),
    new Animated.Value(0),
  ]).current;

  useEffect(() => {
    if (!active) {
      for (const wave of waves) {
        wave.stopAnimation();
        wave.setValue(0);
      }
      return;
    }
    const loops = waves.map((wave, index) =>
      Animated.loop(
        Animated.sequence([
          Animated.delay(index * 700),
          Animated.timing(wave, {
            toValue: 1,
            duration: 2100,
            easing: Easing.out(Easing.quad),
            useNativeDriver: true,
          }),
          Animated.timing(wave, {
            toValue: 0,
            duration: 0,
            useNativeDriver: true,
          }),
        ]),
      ),
    );
    for (const loop of loops) {
      loop.start();
    }
    return () => {
      for (const loop of loops) {
        loop.stop();
      }
    };
  }, [active, waves]);

  if (!active) {
    return null;
  }

  return (
    <View pointerEvents="none" style={styles.dockPulseHost}>
      {waves.map((wave, index) => (
        <Animated.View
          key={index}
          style={[
            styles.dockPulseRing,
            {
              opacity: wave.interpolate({
                inputRange: [0, 0.15, 1],
                outputRange: [0.55, 0.35, 0],
              }),
              transform: [
                {
                  scale: wave.interpolate({
                    inputRange: [0, 1],
                    outputRange: [0.55, 1.85],
                  }),
                },
              ],
            },
          ]}
        />
      ))}
    </View>
  );
}

function CaptainDock({
  tab,
  roomBadge,
  activeOrders,
  onHome,
  onRoom,
  onMine,
}: {
  tab: "home" | "room" | "mine";
  roomBadge: number;
  activeOrders: boolean;
  onHome: () => void;
  onRoom: () => void;
  onMine: () => void;
}) {
  const styles = useStyles();
  const { exitChromeScreen } = useChromeNav();
  const insets = useSafeAreaInsets();
  const bottomGap = Math.max(insets.bottom, 8) + 8;
  return (
    <View style={[styles.dock, { bottom: bottomGap }]}>
      <DockButton
        label="الرئيسية"
        icon="home"
        active={tab === "home"}
        onPress={() => {
          exitChromeScreen();
          onHome();
        }}
      />
      <DockButton
        label="غرفة الطلبات"
        icon="list"
        active={tab === "room"}
        badge={roomBadge}
        onPress={() => {
          exitChromeScreen();
          onRoom();
        }}
      />
      <DockButton
        label="طلباتي"
        icon="bicycle"
        active={tab === "mine"}
        pulse={activeOrders}
        onPress={() => {
          exitChromeScreen();
          onMine();
        }}
      />
    </View>
  );
}

function DockButton({
  label,
  icon,
  active,
  badge = 0,
  pulse = false,
  onPress,
}: {
  label: string;
  icon: "home" | "list" | "bicycle";
  active: boolean;
  badge?: number;
  pulse?: boolean;
  onPress: () => void;
}) {
  const theme = useTheme();
  const styles = useStyles();
  return (
    <Pressable
      style={({ pressed }) => [styles.dockButton, pressed ? styles.dockPressed : null]}
      onPress={onPress}
      accessibilityRole="tab"
      accessibilityState={{ selected: active }}
      accessibilityLabel={
        badge > 0
          ? `${label}، ${badge} جديد`
          : pulse
            ? `${label}، طلبات جارية`
            : label
      }
    >
      <View style={styles.dockIconWrap}>
        <DockPulseRings active={pulse} />
        <Ionicons name={icon} size={22} color={active ? theme.primary : theme.muted} />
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
        numberOfLines={2}
      >
        {label}
      </Text>
    </Pressable>
  );
}

type OrderNotice = {
  orderId: string;
  code: string;
  customerName: string | null;
  text: string;
  kind: "purchases" | "fee";
};

type MinePatch =
  | { kind: "status"; orderId: string; status: OrderStatus }
  | { kind: "fee"; orderId: string; deliveryFee: string }
  | {
      kind: "items";
      orderId: string;
      purchaseSummary: string;
      repurchase: boolean;
      items: Array<{ id: string; description: string; lineAmount: string }>;
    };

function useLiveOrders(
  session: Session,
  onPulse: () => void,
  onUpdated: (notice: OrderNotice) => void,
  onArrival: (preview: OrderPreview) => void,
  onPatched: (patch: MinePatch) => void,
) {
  const onPulseRef = useRef(onPulse);
  const onUpdatedRef = useRef(onUpdated);
  const onArrivalRef = useRef(onArrival);
  const onPatchedRef = useRef(onPatched);
  onPulseRef.current = onPulse;
  onUpdatedRef.current = onUpdated;
  onArrivalRef.current = onArrival;
  onPatchedRef.current = onPatched;
  useEffect(() => {
    const socket = io(apiUrl(), {
      auth: { token: session.accessToken, appVersion: appVersion() },
      reconnection: true,
    });
    const bump = () => onPulseRef.current();
    socket.on("connect", bump);
    socket.on("order.available.upserted", (payload: unknown) => {
      const preview = readPreview(payload);
      if (preview) {
        onArrivalRef.current(preview);
      }
    });
    socket.on("order.available.removed", bump);
    socket.on("order.assigned", bump);
    socket.on("order.assignment.lost", bump);
    socket.on("order.released", bump);
    socket.on("order.status.changed", (payload: unknown) => {
      const patch = readStatusPatch(payload);
      if (patch) {
        onPatchedRef.current(patch);
      }
      bump();
    });
    socket.on("order.updated", (payload: unknown) => {
      const notice = readNotice(payload);
      if (notice) {
        onUpdatedRef.current(notice);
      }
      const patch = readItemsPatch(payload);
      if (patch) {
        onPatchedRef.current(patch);
      }
      bump();
    });
    socket.on("order.priced", (payload: unknown) => {
      const notice = readPrice(payload);
      if (notice) {
        onUpdatedRef.current(notice);
      }
      const patch = readFeePatch(payload);
      if (patch) {
        onPatchedRef.current(patch);
      }
    });
    return () => {
      socket.close();
    };
  }, [session.accessToken]);
}

function readNotice(payload: unknown): OrderNotice | null {
  if (!payload || typeof payload !== "object") {
    return null;
  }
  if (
    !("orderId" in payload) ||
    !("code" in payload) ||
    !("purchaseSummary" in payload)
  ) {
    return null;
  }
  const record = payload as Record<string, unknown>;
  if (
    typeof record.orderId !== "string" ||
    typeof record.code !== "string" ||
    typeof record.purchaseSummary !== "string"
  ) {
    return null;
  }
  const customerName =
    "customerName" in record && typeof record.customerName === "string"
      ? record.customerName
      : null;
  const repurchase = "repurchase" in record && record.repurchase === true;
  return {
    orderId: record.orderId,
    code: record.code,
    customerName,
    kind: "purchases",
    text: repurchase
      ? `أُضيفت مواد: ${record.purchaseSummary}. أدخل الأثمان ثم أكمل الشراء.`
      : `أُضيفت مواد: ${record.purchaseSummary}`,
  };
}

function readStatusPatch(payload: unknown): MinePatch | null {
  const record = objectOf(payload);
  if (!record || typeof record.orderId !== "string" || !isStatus(record.toStatus)) {
    return null;
  }
  return { kind: "status", orderId: record.orderId, status: record.toStatus };
}

function readFeePatch(payload: unknown): MinePatch | null {
  const record = objectOf(payload);
  if (!record || typeof record.orderId !== "string" || typeof record.deliveryFee !== "string") {
    return null;
  }
  return { kind: "fee", orderId: record.orderId, deliveryFee: record.deliveryFee };
}

function readItemsPatch(payload: unknown): MinePatch | null {
  const record = objectOf(payload);
  if (
    !record ||
    typeof record.orderId !== "string" ||
    typeof record.purchaseSummary !== "string" ||
    !Array.isArray(record.items)
  ) {
    return null;
  }
  const items: Array<{ id: string; description: string; lineAmount: string }> = [];
  for (const entry of record.items) {
    if (!entry || typeof entry !== "object") {
      return null;
    }
    const item = entry as Record<string, unknown>;
    if (
      typeof item.id !== "string" ||
      typeof item.description !== "string" ||
      typeof item.lineAmount !== "string"
    ) {
      return null;
    }
    items.push({
      id: item.id,
      description: item.description,
      lineAmount: item.lineAmount,
    });
  }
  if (items.length < 1) {
    return null;
  }
  return {
    kind: "items",
    orderId: record.orderId,
    purchaseSummary: record.purchaseSummary,
    repurchase: record.repurchase === true,
    items,
  };
}

function applyMinePatch(
  orders: OrderDetail[],
  patch: MinePatch,
  allowedStatuses: readonly OrderStatus[] = CAPTAIN_ORDER_STATUSES,
): OrderDetail[] {
  return orders.flatMap((order) => {
    if (order.id !== patch.orderId) {
      return [order];
    }
    if (patch.kind === "status") {
      if (!(allowedStatuses as readonly OrderStatus[]).includes(patch.status)) {
        return [];
      }
      return [{ ...order, status: patch.status }];
    }
    if (patch.kind === "fee") {
      return [{
        ...order,
        deliveryFee: patch.deliveryFee,
        customerTotal: order.itemsSubtotal
          ? String(
              Number(order.itemsSubtotal) +
                Number(order.waitFee || "0") +
                Number(patch.deliveryFee),
            )
          : String(Number(order.waitFee || "0") + Number(patch.deliveryFee)),
      }];
    }
    const itemsSubtotal = patch.items.reduce(
      (sum, item) => sum + Number(item.lineAmount || "0"),
      0,
    );
    const delivery = Number(order.deliveryFee || "0");
    return [{
      ...order,
      status: patch.repurchase ? "ASSIGNED" : order.status,
      hasReceipt: patch.repurchase ? false : order.hasReceipt,
      itemsSubtotal: String(itemsSubtotal),
      customerTotal: String(
        itemsSubtotal + delivery + Number(order.waitFee || "0"),
      ),
      items: patch.items.map((item) => ({
        id: item.id,
        description: item.description,
        quantity: 1,
        lineAmount: item.lineAmount,
      })),
    }];
  });
}

function objectOf(payload: unknown): Record<string, unknown> | null {
  if (!payload || typeof payload !== "object") {
    return null;
  }
  return payload as Record<string, unknown>;
}

function isStatus(value: unknown): value is OrderStatus {
  return typeof value === "string" && (ORDER_STATUSES as readonly string[]).includes(value);
}

function readPrice(payload: unknown): OrderNotice | null {
  if (!payload || typeof payload !== "object") {
    return null;
  }
  if (!("orderId" in payload) || !("code" in payload) || !("deliveryFee" in payload)) {
    return null;
  }
  const record = payload as Record<string, unknown>;
  if (
    typeof record.orderId !== "string" ||
    typeof record.code !== "string" ||
    typeof record.deliveryFee !== "string"
  ) {
    return null;
  }
  return {
    orderId: record.orderId,
    code: record.code,
    customerName: null,
    kind: "fee",
    text: `حُددت أجرة التوصيل: ${record.deliveryFee} ل.س`,
  };
}

function readPreview(payload: unknown): OrderPreview | null {
  if (!payload || typeof payload !== "object") {
    return null;
  }
  const record = payload as Record<string, unknown>;
  if (
    typeof record.orderId !== "string" ||
    typeof record.code !== "string" ||
    typeof record.purchaseSummary !== "string" ||
    typeof record.itemCount !== "number" ||
    record.currencyCode !== "SYP" ||
    typeof record.availableAt !== "string"
  ) {
    return null;
  }
  const fee = record.deliveryFee;
  const area = record.areaLabel;
  return {
    orderId: record.orderId,
    code: record.code,
    areaLabel: typeof area === "string" ? area : null,
    purchaseSummary: record.purchaseSummary,
    itemCount: record.itemCount,
    deliveryFee: typeof fee === "string" ? fee : null,
    currencyCode: "SYP",
    availableAt: record.availableAt,
  };
}

function CaptainDuty({
  session,
  onSession,
}: {
  session: Session;
  onSession: (session: Session) => void;
}) {
  const styles = useStyles();
  const [profile, setProfile] = useState<CaptainProfileView | null>(null);
  const [stats, setStats] = useState<CaptainOrderStats | null>(null);
  const [custodyBalance, setCustodyBalance] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let active = true;
    setLoading(true);
    void Promise.all([
      apiFetch(session, "/captains/me", { method: "GET" }, onSession),
      apiFetch(session, "/custody/me", { method: "GET" }, onSession),
    ]).then(async ([meResponse, custodyResponse]) => {
      if (!active) {
        return;
      }
      if (!meResponse?.ok) {
        setError("تعذر تحميل الملف");
        setLoading(false);
        return;
      }
      const body: unknown = await meResponse.json();
      if (
        body &&
        typeof body === "object" &&
        "captain" in body &&
        body.captain &&
        typeof body.captain === "object"
      ) {
        setProfile(body.captain as CaptainProfileView);
        if ("stats" in body && body.stats && typeof body.stats === "object") {
          setStats(body.stats as CaptainOrderStats);
        }
        setError("");
      }
      if (custodyResponse?.ok) {
        const custodyBody: unknown = await custodyResponse
          .json()
          .catch(() => null);
        if (
          custodyBody &&
          typeof custodyBody === "object" &&
          "custody" in custodyBody &&
          custodyBody.custody &&
          typeof custodyBody.custody === "object" &&
          "balance" in custodyBody.custody &&
          typeof custodyBody.custody.balance === "string"
        ) {
          setCustodyBalance(custodyBody.custody.balance);
        } else {
          setCustodyBalance("0");
        }
      } else {
        setCustodyBalance("0");
      }
      setLoading(false);
    });
    return () => {
      active = false;
    };
  }, [session, onSession]);

  if (loading) {
    return <ScreenPlaceholder lines={5} label="جاري تحميل الإحصائيات…" />;
  }

  return (
    <View style={styles.duty}>
      <View style={styles.statHero}>
        <Text style={styles.statHeroLabel}>العمولة المترتبة عليك</Text>
        <Text style={styles.statHeroValue}>
          {stats ? `${stats.companyCommission} ل.س` : "—"}
        </Text>
        <Text style={styles.statHeroHint}>
          من الطلبات غير المسدّدة فقط — التقارير الكاملة من القائمة
        </Text>
      </View>
      <View style={styles.statGrid}>
        <View style={styles.statCard}>
          <Text style={styles.statLabel}>مكتمل</Text>
          <Text style={styles.statValue}>{stats?.completedCount ?? "—"}</Text>
        </View>
        <View style={styles.statCard}>
          <Text style={styles.statLabel}>نشط الآن</Text>
          <Text style={styles.statValue}>{stats?.activeCount ?? "—"}</Text>
        </View>
        <View style={styles.statCard}>
          <Text style={styles.statLabel}>اجور الطلبات  </Text>
          <Text style={styles.statValue}>
            {stats ? stats.totalDeliveryFees : "—"}
          </Text>
        </View>
        <View style={styles.statCard}>
          <Text style={styles.statLabel}>صافي  </Text>
          <Text style={styles.statValue}>
            {stats ? stats.captainEarningsDue : "—"}
          </Text>
        </View>
        <View style={styles.statCard}>
          <Text style={styles.statLabel}>رصيد العهدة</Text>
          <Text style={styles.statValue}>{custodyBalance ?? "—"}</Text>
        </View>
      </View>
      {profile && profile.maxActiveOrders > 0 ? (
        <View
          style={styles.capacityTrack}
          accessibilityRole="progressbar"
          accessibilityValue={{
            min: 0,
            max: profile.maxActiveOrders,
            now: Math.min(profile.activeOrderCount, profile.maxActiveOrders),
          }}
        >
          {Array.from({ length: profile.maxActiveOrders }, (_, index) => (
            <View
              key={index}
              style={[
                styles.capacitySegment,
                index < profile.activeOrderCount
                  ? styles.capacitySegmentFilled
                  : null,
              ]}
            />
          ))}
        </View>
      ) : null}
      {error.length > 0 ? (
        <Text style={styles.dutyError} accessibilityRole="alert">
          {error}
        </Text>
      ) : null}
    </View>
  );
}

type MineBoardTab = "active" | "delivered" | "cancelled";

const MINE_TAB_STATUSES: Record<MineBoardTab, readonly OrderStatus[]> = {
  active: ACTIVE_ORDER_STATUSES,
  delivered: ["DELIVERED", "COMPLETED"],
  cancelled: ["CANCELLED"],
};

function CaptainOrders({
  scope,
  session,
  onSession,
  canClaim,
  pulse,
  roomEntry,
  arrival,
  editedPurchaseIds,
  focusMineOrderId,
  onFocusMineOrderHandled,
  onViewEditedOrder,
  onClaimed,
  onActiveOrderSettled,
  patchRef,
  onPriceFocus,
}: {
  scope: "room" | "mine";
  session: Session;
  onSession: (session: Session) => void;
  canClaim: boolean;
  pulse: number;
  roomEntry: number;
  arrival: OrderPreview | null;
  editedPurchaseIds: Record<string, true>;
  focusMineOrderId: string | null;
  onFocusMineOrderHandled: () => void;
  onViewEditedOrder: (orderId: string) => void;
  onClaimed: () => void;
  onActiveOrderSettled: () => void;
  patchRef: { current: (patch: MinePatch) => void };
  onPriceFocus?: (node: View) => void;
}) {
  const theme = useTheme();
  const styles = useStyles();
  const [availableOrders, setAvailableOrders] = useState<OrderPreview[]>([]);
  const [mine, setMine] = useState<OrderDetail[]>([]);
  const [mineTab, setMineTab] = useState<MineBoardTab>("active");
  const [prices, setPrices] = useState<Record<string, Record<string, string>>>({});
  const [itemNames, setItemNames] = useState<
    Record<string, Record<string, string>>
  >({});
  const [extraLines, setExtraLines] = useState<
    Record<string, Array<{ key: string; description: string; lineAmount: string }>>
  >({});
  const [removedItemIds, setRemovedItemIds] = useState<
    Record<string, string[]>
  >({});
  const [purchaseError, setPurchaseError] = useState<{
    orderId: string;
    message: string;
    items: Record<string, { name: boolean; price: boolean }>;
    extras: Record<string, { name: boolean; price: boolean }>;
    all: boolean;
  } | null>(null);
  const purchaseAnchor = useRef<View | null>(null);
  const [error, setError] = useState("");
  const [pendingId, setPendingId] = useState<string | null>(null);
  const [activeOrderId, setActiveOrderId] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const allowedMineStatuses = MINE_TAB_STATUSES[mineTab];
  const reloadSeq = useRef(0);

  async function reload(options?: { quiet?: boolean }) {
    const seq = reloadSeq.current + 1;
    reloadSeq.current = seq;
    if (!options?.quiet) {
      setLoading(true);
    }
    const path =
      scope === "room"
        ? "/orders/available?pageSize=20"
        : `/orders/mine?pageSize=20&status=${allowedMineStatuses.join(",")}`;
    const response = await apiFetch(session, path, { method: "GET" }, onSession);
    if (seq !== reloadSeq.current) {
      return;
    }
    if (!response?.ok) {
      setError("تعذر تحميل الطلبات");
      setLoading(false);
      return;
    }
    const body: unknown = await response.json();
    if (seq !== reloadSeq.current) {
      return;
    }
    if (scope === "room") {
      setAvailableOrders(readOrders<OrderPreview>(body));
    } else {
      const orders = readOrders<OrderDetail>(body).filter((order) =>
        (allowedMineStatuses as readonly OrderStatus[]).includes(order.status),
      );
      setMine(orders);
      setPrices((current) => {
        const next = { ...current };
        for (const order of orders) {
          const existing = next[order.id] ?? {};
          const row: Record<string, string> = {};
          for (const item of order.items) {
            row[item.id] =
              existing[item.id] ??
              (item.lineAmount !== "0" ? item.lineAmount : "");
          }
          next[order.id] = row;
        }
        return next;
      });
    }
    setError("");
    setLoading(false);
  }

  useEffect(() => {
    patchRef.current = (patch) => {
      if (scope !== "mine") {
        return;
      }
      if (patch.kind === "items") {
        setPrices((current) => {
          const next = { ...current };
          const row: Record<string, string> = {};
          for (const item of patch.items) {
            row[item.id] = item.lineAmount !== "0" ? item.lineAmount : "";
          }
          next[patch.orderId] = row;
          return next;
        });
      }
      setMine((current) => applyMinePatch(current, patch, allowedMineStatuses));
    };
  }, [patchRef, scope, allowedMineStatuses]);

  useEffect(() => {
    if (scope !== "room" || !arrival) {
      return;
    }
    setAvailableOrders((current) => [
      arrival,
      ...current.filter((order) => order.orderId !== arrival.orderId),
    ]);
  }, [arrival, scope]);

  useEffect(() => {
    let active = true;
    void reload().catch(() => {
      if (active) {
        setError("تعذر تحميل الطلبات");
      }
    });
    const appState = AppState.addEventListener("change", (state) => {
      if (state === "active") {
        void reload();
      }
    });
    return () => {
      active = false;
      appState.remove();
    };
  }, [session, onSession, pulse, scope, roomEntry, mineTab]);

  useEffect(() => {
    if (scope !== "mine" || !focusMineOrderId) {
      return;
    }
    setMineTab("active");
    setActiveOrderId(focusMineOrderId);
    onViewEditedOrder(focusMineOrderId);
    onFocusMineOrderHandled();
  }, [
    scope,
    focusMineOrderId,
    onFocusMineOrderHandled,
    onViewEditedOrder,
  ]);

  useEffect(() => {
    if (scope !== "mine" || mineTab !== "active") {
      return;
    }
    if (mine.length === 0) {
      setActiveOrderId(null);
      return;
    }
    if (!activeOrderId || !mine.some((order) => order.id === activeOrderId)) {
      setActiveOrderId(mine[0]?.id ?? null);
    }
  }, [scope, mineTab, mine, activeOrderId]);

  useEffect(() => {
    if (!purchaseError || scope !== "mine") {
      return;
    }
    const node = purchaseAnchor.current;
    if (node && onPriceFocus) {
      onPriceFocus(node);
    }
  }, [purchaseError, scope, onPriceFocus]);

  useEffect(() => {
    if (scope !== "mine" || mineTab !== "active") {
      return;
    }
    setExtraLines((current) => {
      let changed = false;
      const next = { ...current };
      for (const order of mine) {
        const buying =
          order.status === "ASSIGNED" ||
          order.status === "PICKING_UP" ||
          order.status === "PICKED_UP" ||
          order.status === "ON_THE_WAY";
        if (!buying) {
          continue;
        }
        const dropped = new Set(removedItemIds[order.id] ?? []);
        const visibleItems = order.items.filter((item) => !dropped.has(item.id));
        const extras = next[order.id] ?? [];
        if (visibleItems.length === 0 && extras.length === 0) {
          next[order.id] = [
            {
              key: `new-${order.id}-seed`,
              description: "",
              lineAmount: "",
            },
          ];
          changed = true;
        }
      }
      return changed ? next : current;
    });
  }, [scope, mineTab, mine, removedItemIds]);

  async function claim(orderId: string) {
    if (!canClaim) {
      devLog("POST /orders/claim لم يُرسل: الكابتن غير متاح");
      setError("افتح التوفر من القائمة قبل الاستلام");
      return;
    }
    setPendingId(orderId);
    setError("");
    const response = await apiFetch(
      session,
      `/orders/${orderId}/claim`,
      { method: "POST" },
      onSession,
    );
    setPendingId(null);
    if (!response) {
      setError("تعذر الاتصال بالخادم");
      return;
    }
    const body: unknown = await response.json().catch(() => null);
    if (!response.ok) {
      setError(messageOf(body));
      return;
    }
    setAvailableOrders((current) =>
      current.filter((order) => order.orderId !== orderId),
    );
    setActiveOrderId(orderId);
    onClaimed();
  }

  async function advance(orderId: string, status: OrderStatus) {
    setPendingId(orderId);
    const response = await apiFetch(
      session,
      `/orders/${orderId}/status`,
      {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ status }),
      },
      onSession,
    );
    setPendingId(null);
    const body: unknown = await response?.json().catch(() => null);
    if (!response?.ok) {
      setError(messageOf(body));
      return;
    }
    await reload({ quiet: true });
  }

  async function collectAndComplete(order: OrderDetail) {
    if (!order.customerTotal) {
      setError("لا يوجد إجمالي للتحصيل");
      return;
    }
    setPendingId(order.id);
    setError("");
    const wasActive = (ACTIVE_ORDER_STATUSES as readonly OrderStatus[]).includes(
      order.status,
    );
    let leftActive = false;
    if (order.status === "ON_THE_WAY") {
      const delivered = await apiFetch(
        session,
        `/orders/${order.id}/status`,
        {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ status: "DELIVERED" }),
        },
        onSession,
      );
      if (!delivered?.ok) {
        setPendingId(null);
        const body: unknown = await delivered?.json().catch(() => null);
        setError(messageOf(body));
        return;
      }
      leftActive = wasActive;
    }
    const collected = await apiFetch(
      session,
      `/collections/orders/${order.id}`,
      {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          amount: order.customerTotal,
          idempotencyKey: `mobile-collect-${order.id}`,
        }),
      },
      onSession,
    );
    if (!collected?.ok) {
      setPendingId(null);
      const body: unknown = await collected?.json().catch(() => null);
      setError(messageOf(body));
      if (leftActive) {
        onActiveOrderSettled();
      }
      await reload({ quiet: true });
      return;
    }
    const completed = await apiFetch(
      session,
      `/orders/${order.id}/status`,
      {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ status: "COMPLETED" }),
      },
      onSession,
    );
    setPendingId(null);
    if (!completed?.ok) {
      const body: unknown = await completed?.json().catch(() => null);
      setError(messageOf(body));
      if (leftActive) {
        onActiveOrderSettled();
      }
      await reload({ quiet: true });
      return;
    }
    if (leftActive) {
      onActiveOrderSettled();
    }
    await reload({ quiet: true });
  }

  async function completePurchase(order: OrderDetail) {
    const row = prices[order.id] ?? {};
    const names = itemNames[order.id] ?? {};
    const extras = extraLines[order.id] ?? [];
    const dropped = new Set(removedItemIds[order.id] ?? []);
    const existing = order.items
      .filter((item) => !dropped.has(item.id))
      .map((item) => {
        const typed = (row[item.id] ?? "").trim();
        const fallback = item.lineAmount !== "0" ? item.lineAmount : "";
        const description = (names[item.id] ?? item.description).trim();
        return {
          id: item.id,
          description,
          lineAmount: typed.length > 0 ? typed : fallback,
        };
      });
    const added = extras
      .map((line) => ({
        description: line.description.trim(),
        lineAmount: line.lineAmount.trim(),
      }))
      .filter((line) => line.description.length > 0 || line.lineAmount.length > 0);
    const itemMarks: Record<string, { name: boolean; price: boolean }> = {};
    const extraMarks: Record<string, { name: boolean; price: boolean }> = {};
    for (const item of existing) {
      const name = item.description.length === 0;
      const price = item.lineAmount.length === 0;
      if (name || price) {
        itemMarks[item.id] = { name, price };
      }
    }
    const extrasRaw = extraLines[order.id] ?? [];
    for (const line of extrasRaw) {
      const kept =
        line.description.trim().length > 0 || line.lineAmount.trim().length > 0;
      if (!kept) {
        continue;
      }
      const name = line.description.trim().length === 0;
      const price = line.lineAmount.trim().length === 0;
      if (name || price) {
        extraMarks[line.key] = { name, price };
      }
    }
    const missingName =
      Object.values(itemMarks).some((mark) => mark.name) ||
      Object.values(extraMarks).some((mark) => mark.name);
    const missingPrice =
      Object.values(itemMarks).some((mark) => mark.price) ||
      Object.values(extraMarks).some((mark) => mark.price);
    if (existing.length + added.length < 1) {
      showPurchaseError(order.id, "أضف بند مشتريات واحدًا على الأقل", {}, {}, true);
      return;
    }
    if (missingName || missingPrice) {
      showPurchaseError(
        order.id,
        missingName
          ? "أدخل اسم كل بند"
          : "أدخل ثمن كل بند قبل إكمال الشراء",
        itemMarks,
        extraMarks,
        false,
      );
      return;
    }
    const items = [...existing, ...added];
    setPendingId(order.id);
    setError("");
    setPurchaseError(null);
    const response = await apiFetch(
      session,
      `/orders/${order.id}/purchase`,
      {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ items }),
      },
      onSession,
    );
    setPendingId(null);
    const body: unknown = await response?.json().catch(() => null);
    if (!response?.ok) {
      showPurchaseError(order.id, messageOf(body), {}, {}, true);
      return;
    }
    setExtraLines((current) => {
      const next = { ...current };
      delete next[order.id];
      return next;
    });
    setItemNames((current) => {
      const next = { ...current };
      delete next[order.id];
      return next;
    });
    setRemovedItemIds((current) => {
      const next = { ...current };
      delete next[order.id];
      return next;
    });
    setPurchaseError(null);
    await reload({ quiet: true });
  }

  function showPurchaseError(
    orderId: string,
    message: string,
    items: Record<string, { name: boolean; price: boolean }>,
    extras: Record<string, { name: boolean; price: boolean }>,
    all: boolean,
  ) {
    setPurchaseError({ orderId, message, items, extras, all });
  }

  function relaxPurchaseMark(
    orderId: string,
    kind: "items" | "extras",
    key: string,
    field: "name" | "price",
  ) {
    setPurchaseError((current) => {
      if (!current || current.orderId !== orderId) {
        return current;
      }
      const bucket = { ...current[kind] };
      const mark = bucket[key];
      if (current.all || !mark) {
        return null;
      }
      const nextMark = { ...mark, [field]: false };
      if (!nextMark.name && !nextMark.price) {
        delete bucket[key];
      } else {
        bucket[key] = nextMark;
      }
      const next = { ...current, [kind]: bucket, all: false };
      const remaining =
        Object.keys(next.items).length + Object.keys(next.extras).length;
      return remaining > 0 ? next : null;
    });
  }

  function setItemPrice(orderId: string, itemId: string, value: string) {
    const digits = value.replace(/[^\d]/g, "");
    setPrices((current) => ({
      ...current,
      [orderId]: {
        ...(current[orderId] ?? {}),
        [itemId]: digits,
      },
    }));
    if (digits.length > 0) {
      relaxPurchaseMark(orderId, "items", itemId, "price");
    }
  }

  function setItemName(orderId: string, itemId: string, value: string) {
    setItemNames((current) => ({
      ...current,
      [orderId]: {
        ...(current[orderId] ?? {}),
        [itemId]: value,
      },
    }));
    if (value.trim().length > 0) {
      relaxPurchaseMark(orderId, "items", itemId, "name");
    }
  }

  function isPurchaseDirty(order: OrderDetail): boolean {
    const names = itemNames[order.id] ?? {};
    const row = prices[order.id] ?? {};
    const extras = extraLines[order.id] ?? [];
    const dropped = removedItemIds[order.id] ?? [];
    if (extras.length > 0 || dropped.length > 0) {
      return true;
    }
    for (const item of order.items) {
      const name = names[item.id];
      if (name !== undefined && name.trim() !== item.description.trim()) {
        return true;
      }
      const typed = (row[item.id] ?? "").trim();
      if (typed.length === 0) {
        continue;
      }
      const original = item.lineAmount !== "0" ? item.lineAmount : "";
      if (typed !== original) {
        return true;
      }
    }
    return false;
  }

  function addExtraLine(orderId: string) {
    setExtraLines((current) => ({
      ...current,
      [orderId]: [
        ...(current[orderId] ?? []),
        {
          key: `new-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
          description: "",
          lineAmount: "",
        },
      ],
    }));
  }

  function removeExistingItem(orderId: string, itemId: string) {
    setRemovedItemIds((current) => {
      const prior = current[orderId] ?? [];
      if (prior.includes(itemId)) {
        return current;
      }
      return {
        ...current,
        [orderId]: [...prior, itemId],
      };
    });
  }

  function updateExtraLine(
    orderId: string,
    key: string,
    patch: Partial<{ description: string; lineAmount: string }>,
  ) {
    const amount =
      patch.lineAmount !== undefined
        ? patch.lineAmount.replace(/[^\d]/g, "")
        : undefined;
    setExtraLines((current) => ({
      ...current,
      [orderId]: (current[orderId] ?? []).map((line) =>
        line.key === key
          ? {
              ...line,
              ...patch,
              lineAmount: amount !== undefined ? amount : line.lineAmount,
            }
          : line,
      ),
    }));
    if (patch.description !== undefined && patch.description.trim().length > 0) {
      relaxPurchaseMark(orderId, "extras", key, "name");
    }
    if (amount !== undefined && amount.length > 0) {
      relaxPurchaseMark(orderId, "extras", key, "price");
    }
  }

  function removeExtraLine(orderId: string, key: string) {
    setExtraLines((current) => ({
      ...current,
      [orderId]: (current[orderId] ?? []).filter((line) => line.key !== key),
    }));
  }

  if (scope === "mine") {
    const emptyCopy =
      mineTab === "active"
        ? "لا توجد طلبات جارية الآن."
        : mineTab === "delivered"
          ? "لا توجد طلبات مسلّمة هنا."
          : "لا توجد طلبات ملغاة هنا.";
    const ledeCopy =
      mineTab === "active"
        ? "الطلبات الجارية التي استلمتها وما زالت قيد التنفيذ."
        : mineTab === "delivered"
          ? "الطلبات التي تم تسليمها أو إكمالها."
          : "الطلبات الملغاة التي كانت مسندة إليك.";
    return (
      <View style={styles.duty}>
        <Text style={styles.kicker}>طلباتي</Text>
        <Text style={styles.body}>{ledeCopy}</Text>
        <View style={styles.mineTabs}>
          {(
            [
              { key: "active", label: "الجارية" },
              { key: "delivered", label: "تم التسليم" },
              { key: "cancelled", label: "الملغاة" },
            ] as const
          ).map((tab) => {
            const on = mineTab === tab.key;
            return (
              <Pressable
                key={tab.key}
                style={[styles.mineTab, on ? styles.mineTabOn : null]}
                onPress={() => setMineTab(tab.key)}
                accessibilityRole="tab"
                accessibilityState={{ selected: on }}
              >
                <Text
                  style={[styles.mineTabText, on ? styles.mineTabTextOn : null]}
                >
                  {tab.label}
                </Text>
              </Pressable>
            );
          })}
        </View>
        {loading ? (
          <ScreenPlaceholder lines={3} label="جاري تحميل طلباتك…" />
        ) : mine.length === 0 ? (
          <Text style={styles.body}>{emptyCopy}</Text>
        ) : mineTab === "active" ? (
          <View style={styles.activeOrdersPanel}>
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={styles.customerTabs}
            >
              {mine.map((order) => {
                const on = order.id === activeOrderId;
                const edited = Boolean(editedPurchaseIds[order.id]);
                const label = order.customerName?.trim() || "بدون اسم";
                return (
                  <Pressable
                    key={order.id}
                    style={[styles.customerTab, on ? styles.customerTabOn : null]}
                    onPress={() => {
                      setActiveOrderId(order.id);
                      onViewEditedOrder(order.id);
                    }}
                    accessibilityRole="tab"
                    accessibilityState={{ selected: on }}
                    accessibilityLabel={
                      edited ? `${label}، تحديث مشتريات` : label
                    }
                  >
                    {edited ? <View style={styles.purchaseEditDot} /> : null}
                    <Text
                      style={[
                        styles.customerTabText,
                        on ? styles.customerTabTextOn : null,
                      ]}
                      numberOfLines={1}
                    >
                      {label}
                    </Text>
                  </Pressable>
                );
              })}
            </ScrollView>
            {(() => {
              const order =
                mine.find((item) => item.id === activeOrderId) ?? mine[0];
              return order ? renderMineOrderCard(order) : null;
            })()}
          </View>
        ) : (
          mine.map((order) => renderMineOrderCard(order))
        )}
        {error.length > 0 ? (
          <Text style={styles.dutyError} accessibilityRole="alert">
            {error}
          </Text>
        ) : null}
      </View>
    );
  }

  function renderMineOrderCard(order: OrderDetail) {
    const interactive = mineTab === "active";
    const orderBusy = pendingId === order.id;
    const buying =
      interactive &&
      (order.status === "ASSIGNED" ||
        order.status === "PICKING_UP" ||
        order.status === "PICKED_UP" ||
        order.status === "ON_THE_WAY");
    const alreadyPurchased =
      order.status === "ON_THE_WAY" ||
      order.items.some((item) => item.lineAmount !== "0");
    const purchaseDirty = isPurchaseDirty(order);
    const showPurchaseSave = buying && (!alreadyPurchased || purchaseDirty);
    const actionsLocked = orderBusy || (alreadyPurchased && purchaseDirty);
    const canDeliver =
      interactive &&
      order.status === "ON_THE_WAY" &&
      Boolean(order.customerTotal);
    const canCollect =
      mineTab === "delivered" && order.status === "DELIVERED";
    const showInvoice = order.items.some((item) => item.lineAmount !== "0");
    const tone = statusTone(theme, order.status);
    const row = prices[order.id] ?? {};
    return (
      <View key={order.id} style={styles.orderCard}>
        <View style={[styles.statusBadge, { backgroundColor: tone.bg }]}>
          <Text style={[styles.statusBadgeText, { color: tone.fg }]}>
            {ORDER_STATUS_LABELS[order.status]}
          </Text>
        </View>
        <Text style={styles.orderTitle}>
          {order.customerName?.trim() || "بدون اسم"}
        </Text>
        <View style={styles.phoneRow}>
          <Text style={styles.phoneText}>{order.customerPhone}</Text>
          <Pressable
            style={styles.callButton}
            onPress={() => void callCustomer(order.customerPhone)}
            accessibilityRole="button"
            accessibilityLabel={`اتصال بـ ${order.customerPhone}`}
          >
            <Ionicons name="call" size={16} color={theme.onPrimary} />
            <Text style={styles.callButtonText}>اتصال</Text>
          </Pressable>
        </View>
        {order.areaLabel ? (
          <Text style={styles.cardMeta}>جلب المشتريات: {order.areaLabel}</Text>
        ) : null}
        {order.addressLine ||
        pointFromCoords(order.customerLatitude, order.customerLongitude) ? (
          <View style={styles.addressRow}>
            <Text style={[styles.cardMeta, styles.addressText]}>
              التسليم:{" "}
              {order.addressLine?.trim() ||
                (order.areaLabel?.trim() ? order.areaLabel : "موقع محدد")}
            </Text>
            {pointFromCoords(
              order.customerLatitude,
              order.customerLongitude,
            ) ? (
              <Pressable
                style={styles.mapButton}
                onPress={() =>
                  void openCustomerMap(
                    order.customerLatitude,
                    order.customerLongitude,
                  )
                }
                accessibilityRole="button"
                accessibilityLabel="عرض المسار إلى عنوان التسليم على خرائط جوجل"
              >
                <Ionicons name="navigate" size={16} color={theme.onPrimary} />
                <Text style={styles.mapButtonText}>عرض على الخريطة</Text>
              </Pressable>
            ) : null}
          </View>
        ) : null}
        <Text style={styles.sectionLabel}>المشتريات</Text>
        <View
          ref={purchaseAnchor}
          collapsable={false}
          style={styles.purchaseLines}
        >
        {(() => {
          const dropped = new Set(removedItemIds[order.id] ?? []);
          const visibleItems = order.items.filter(
            (item) => !dropped.has(item.id),
          );
          const extras = extraLines[order.id] ?? [];
          if (visibleItems.length === 0 && extras.length === 0) {
            return (
              <Text style={styles.cardMeta}>
                لا بنود بعد — أضف البنود مع أسعارها
              </Text>
            );
          }
          return null;
        })()}
        {order.items
          .filter((item) => !(removedItemIds[order.id] ?? []).includes(item.id))
          .map((item) => {
            const priced =
              (row[item.id] ?? "").length > 0
                ? (row[item.id] ?? "")
                : item.lineAmount !== "0"
                  ? item.lineAmount
                  : "";
            const name =
              (itemNames[order.id] ?? {})[item.id] ?? item.description;
            const marks =
              purchaseError?.orderId === order.id
                ? purchaseError.items[item.id]
                : undefined;
            const flagAll = purchaseError?.orderId === order.id && purchaseError.all;
            return (
              <PriceItemRow
                key={item.id}
                description={name}
                buying={buying}
                priced={priced}
                lineAmount={item.lineAmount}
                invalidName={Boolean(marks?.name || flagAll)}
                invalidPrice={Boolean(marks?.price || flagAll)}
                onChangeDescription={(value) =>
                  setItemName(order.id, item.id, value)
                }
                onChangePrice={(value) =>
                  setItemPrice(order.id, item.id, value)
                }
                onRemove={
                  buying
                    ? () => removeExistingItem(order.id, item.id)
                    : undefined
                }
                onFocusField={onPriceFocus}
              />
            );
          })}
        {(extraLines[order.id] ?? []).map((line) => {
          const marks =
            purchaseError?.orderId === order.id
              ? purchaseError.extras[line.key]
              : undefined;
          const flagAll = purchaseError?.orderId === order.id && purchaseError.all;
          return (
          <ExtraPurchaseRow
            key={line.key}
            description={line.description}
            lineAmount={line.lineAmount}
            invalidName={Boolean(marks?.name || flagAll)}
            invalidPrice={Boolean(marks?.price || flagAll)}
            onChangeDescription={(value) =>
              updateExtraLine(order.id, line.key, {
                description: value,
              })
            }
            onChangeAmount={(value) =>
              updateExtraLine(order.id, line.key, {
                lineAmount: value,
              })
            }
            onRemove={() => removeExtraLine(order.id, line.key)}
            onFocusField={onPriceFocus}
          />
          );
        })}
        {purchaseError?.orderId === order.id ? (
          <Text style={styles.purchaseError} accessibilityRole="alert">
            {purchaseError.message}
          </Text>
        ) : null}
        </View>
        {buying ? (
          <Pressable
            style={styles.addLineBtn}
            onPress={() => addExtraLine(order.id)}
            accessibilityRole="button"
          >
            <Ionicons name="add" size={18} color={theme.primary} />
            <Text style={styles.addLineText}>إضافة بند</Text>
          </Pressable>
        ) : null}
        {showInvoice ||
        order.items.some((item) => {
          if ((removedItemIds[order.id] ?? []).includes(item.id)) {
            return false;
          }
          const typed = row[item.id];
          return (typed && typed.length > 0) || item.lineAmount !== "0";
        }) ||
        (extraLines[order.id] ?? []).some(
          (line) => line.lineAmount.length > 0,
        ) ? (
          <View style={styles.invoiceBox}>
            <Text style={styles.sectionLabel}>الفاتورة</Text>
            <View style={styles.invoiceRow}>
              <Text style={styles.invoiceLabel}>مجموع المشتريات</Text>
              <Text style={styles.invoiceValue}>
                {String(
                  order.items.reduce((sum, item) => {
                    if ((removedItemIds[order.id] ?? []).includes(item.id)) {
                      return sum;
                    }
                    const typed = row[item.id];
                    const amount =
                      typed && typed.length > 0 ? typed : item.lineAmount;
                    return sum + Number(amount || 0);
                  }, 0) +
                    (extraLines[order.id] ?? []).reduce(
                      (sum, line) => sum + Number(line.lineAmount || 0),
                      0,
                    ),
                )}
              </Text>
            </View>
            {order.waitFee && order.waitFee !== "0" ? (
              <View style={styles.invoiceRow}>
                <Text style={styles.invoiceLabel}>
                  انتظار
                  {order.waitMinutes > 5
                    ? ` (${Math.floor((order.waitMinutes - 5) / 5) * 5} د)`
                    : ""}
                </Text>
                <Text style={styles.invoiceValue}>{order.waitFee}</Text>
              </View>
            ) : null}
            <View style={styles.invoiceRow}>
              <Text style={styles.invoiceLabel}>أجرة التوصيل</Text>
              <Text style={styles.invoiceValue}>
                {order.deliveryFee ?? "—"}
              </Text>
            </View>
            <View style={[styles.invoiceRow, styles.invoiceTotal]}>
              <Text style={styles.invoiceTotalLabel}>الإجمالي</Text>
              <Text style={styles.invoiceTotalValue}>
                {order.customerTotal ?? "—"} ل.س
              </Text>
            </View>
          </View>
        ) : (
          <Text style={styles.feeLine}>
            {order.deliveryFee
              ? `أجرة التوصيل ${order.deliveryFee} ل.س`
              : "أجرة التوصيل غير محسوبة بعد"}
          </Text>
        )}
        {showPurchaseSave ? (
          <Pressable
            style={[
              styles.cardAction,
              orderBusy ? styles.cardActionBusy : null,
            ]}
            disabled={orderBusy}
            onPress={() => void completePurchase(order)}
            accessibilityRole="button"
            accessibilityState={{ busy: orderBusy, disabled: orderBusy }}
          >
            {orderBusy ? (
              <ButtonSpinner light />
            ) : (
              <Text style={styles.buttonText}>
                {alreadyPurchased ? "حفظ تعديل المشتريات" : "اكتمل الشراء"}
              </Text>
            )}
          </Pressable>
        ) : null}
        {canDeliver ? (
          <Pressable
            style={[
              styles.cardAction,
              actionsLocked ? styles.cardActionBusy : null,
            ]}
            disabled={actionsLocked}
            onPress={() => void collectAndComplete(order)}
            accessibilityRole="button"
            accessibilityState={{
              busy: orderBusy,
              disabled: actionsLocked,
            }}
          >
            {orderBusy ? (
              <ButtonSpinner light />
            ) : (
              <Text style={styles.buttonText}>تم التسليم</Text>
            )}
          </Pressable>
        ) : null}
        {canCollect ? (
          <Pressable
            style={[
              styles.cardAction,
              actionsLocked ? styles.cardActionBusy : null,
            ]}
            disabled={actionsLocked}
            onPress={() => void collectAndComplete(order)}
            accessibilityRole="button"
            accessibilityState={{
              busy: orderBusy,
              disabled: actionsLocked,
            }}
          >
            {orderBusy ? (
              <ButtonSpinner light />
            ) : (
              <Text style={styles.buttonText}>تحصيل وإكمال</Text>
            )}
          </Pressable>
        ) : null}
      </View>
    );
  }

  return (
    <View style={styles.duty}>
      <Text style={styles.kicker}>غرفة الطلبات</Text>
        <Text style={styles.body}>
        تصل الطلبات فور حفظها. أول كابتن يستلم الطلب يُسنَد إليه.
        </Text>
      {error.length > 0 ? (
        <Text style={styles.dutyError} accessibilityRole="alert">
          {error}
        </Text>
      ) : null}
      {loading ? (
        <ScreenPlaceholder lines={3} label="جاري تحميل الغرفة…" />
      ) : availableOrders.length === 0 ? (
        <Text style={styles.body}>لا يوجد طلب متاح الآن.</Text>
      ) : (
        availableOrders.map((order) => {
          const tone = statusTone(theme, "AVAILABLE");
          return (
            <View key={order.orderId} style={styles.orderCard}>
              <View style={[styles.statusBadge, { backgroundColor: tone.bg }]}>
                <Text style={[styles.statusBadgeText, { color: tone.fg }]}>
                  {ORDER_STATUS_LABELS.AVAILABLE}
                </Text>
        </View>
              <Text style={styles.orderTitle}>
                {order.purchaseSummary.trim() || "طلب بدون مشتريات بعد"}
              </Text>
              {order.areaLabel ? (
                <Text style={styles.cardMeta}>جلب المشتريات: {order.areaLabel}</Text>
              ) : (
                <Text style={styles.cardMeta}>بدون عنوان جلب مشتريات</Text>
              )}
              {order.deliveryFee ? (
                <Text style={styles.feeLine}>أجرة {order.deliveryFee} ل.س</Text>
              ) : null}
              <Pressable
                style={[
                  styles.cardAction,
                  pendingId === order.orderId ? styles.cardActionBusy : null,
                ]}
                disabled={pendingId === order.orderId}
                onPress={() => void claim(order.orderId)}
                accessibilityRole="button"
                accessibilityState={{
                  busy: pendingId === order.orderId,
                  disabled: pendingId === order.orderId,
                }}
              >
                {pendingId === order.orderId ? (
                  <ButtonSpinner light />
                ) : (
                  <Text style={styles.buttonText}>استلام</Text>
                )}
              </Pressable>
      </View>
          );
        })
      )}
    </View>
  );
}

function PriceItemRow({
  description,
  buying,
  priced,
  lineAmount,
  invalidName,
  invalidPrice,
  onChangeDescription,
  onChangePrice,
  onRemove,
  onFocusField,
}: {
  description: string;
  buying: boolean;
  priced: string;
  lineAmount: string;
  invalidName?: boolean;
  invalidPrice?: boolean;
  onChangeDescription: (value: string) => void;
  onChangePrice: (value: string) => void;
  onRemove?: () => void;
  onFocusField?: (node: View) => void;
}) {
  const theme = useTheme();
  const styles = useStyles();
  const wrapRef = useRef<View>(null);
  function focusLift() {
    if (wrapRef.current && onFocusField) {
      onFocusField(wrapRef.current);
      requestAnimationFrame(() => {
        if (wrapRef.current && onFocusField) {
          onFocusField(wrapRef.current);
        }
      });
    }
  }
  if (!buying) {
    return (
      <View ref={wrapRef} collapsable={false} style={styles.itemBox}>
        <Text style={styles.itemTitle}>{description}</Text>
        <Text style={styles.itemPrice}>{lineAmount} ل.س</Text>
      </View>
    );
  }
  return (
    <View ref={wrapRef} collapsable={false} style={styles.itemRow}>
      <TextInput
        style={[
          styles.itemTitleInputCompact,
          invalidName ? styles.lineInputInvalid : null,
        ]}
        value={description}
        onChangeText={onChangeDescription}
        placeholder="البند"
        placeholderTextColor={theme.muted}
        textAlign="right"
        onFocus={focusLift}
        accessibilityLabel="اسم البند"
      />
      <TextInput
        style={[
          styles.priceInputCompact,
          invalidPrice ? styles.lineInputInvalid : null,
        ]}
        keyboardType="number-pad"
        inputMode="numeric"
        placeholder="الثمن"
        placeholderTextColor={theme.muted}
        value={priced}
        onChangeText={onChangePrice}
        onFocus={focusLift}
        accessibilityLabel={`ثمن ${description}`}
      />
      {onRemove ? (
        <Pressable
          style={styles.itemRemoveBtn}
          onPress={onRemove}
          accessibilityRole="button"
          accessibilityLabel="حذف البند"
          hitSlop={8}
        >
          <Ionicons name="close" size={18} color={theme.dangerFg} />
        </Pressable>
      ) : null}
    </View>
  );
}

function ExtraPurchaseRow({
  description,
  lineAmount,
  invalidName,
  invalidPrice,
  onChangeDescription,
  onChangeAmount,
  onRemove,
  onFocusField,
}: {
  description: string;
  lineAmount: string;
  invalidName?: boolean;
  invalidPrice?: boolean;
  onChangeDescription: (value: string) => void;
  onChangeAmount: (value: string) => void;
  onRemove: () => void;
  onFocusField?: (node: View) => void;
}) {
  const theme = useTheme();
  const styles = useStyles();
  const wrapRef = useRef<View>(null);
  function focusLift() {
    if (wrapRef.current && onFocusField) {
      onFocusField(wrapRef.current);
      requestAnimationFrame(() => {
        if (wrapRef.current && onFocusField) {
          onFocusField(wrapRef.current);
        }
      });
    }
  }
  return (
    <View ref={wrapRef} collapsable={false} style={styles.itemRow}>
      <TextInput
        style={[
          styles.itemTitleInputCompact,
          invalidName ? styles.lineInputInvalid : null,
        ]}
        value={description}
        onChangeText={onChangeDescription}
        placeholder="البند"
        placeholderTextColor={theme.muted}
        textAlign="right"
        onFocus={focusLift}
      />
      <TextInput
        style={[
          styles.priceInputCompact,
          invalidPrice ? styles.lineInputInvalid : null,
        ]}
        keyboardType="number-pad"
        inputMode="numeric"
        placeholder="الثمن"
        placeholderTextColor={theme.muted}
        value={lineAmount}
        onChangeText={onChangeAmount}
        onFocus={focusLift}
      />
      <Pressable
        style={styles.itemRemoveBtn}
        onPress={onRemove}
        accessibilityRole="button"
        accessibilityLabel="حذف البند"
        hitSlop={8}
      >
        <Ionicons name="close" size={18} color={theme.dangerFg} />
      </Pressable>
    </View>
  );
}

function readOrders<T>(body: unknown): T[] {
  if (
    body &&
    typeof body === "object" &&
    "orders" in body &&
    Array.isArray(body.orders)
  ) {
    return body.orders as T[];
  }
  return [];
}

function devLog(message: string): void {
  if (__DEV__) {
    console.log(`[api] ${message}`);
  }
}

function messageOf(body: unknown, fallback = "تعذر تنفيذ الطلب"): string {
  if (body && typeof body === "object" && "error" in body) {
    const error = body.error;
    if (
      error &&
      typeof error === "object" &&
      "message" in error &&
      typeof error.message === "string"
    ) {
      return error.message;
    }
  }
  return fallback;
}

function callCustomer(phone: string) {
  const digits = phone.replace(/[^\d+]/g, "");
  if (!digits) {
    return Promise.resolve(false);
  }
  return Linking.openURL(`tel:${digits}`);
}

function openCustomerMap(
  latitude: string | null | undefined,
  longitude: string | null | undefined,
) {
  const point = pointFromCoords(latitude, longitude);
  if (!point) {
    return Promise.resolve(false);
  }
  // Directions from the captain's current GPS position to the customer.
  return Linking.openURL(googleMapsDirectionsUrl(point));
}

function statusTone(
  colors: {
    warmBg: string;
    warmFg: string;
    warningBg: string;
    warningFg: string;
    okBg: string;
    okFg: string;
    neutralBg: string;
    neutralFg: string;
    dangerBg: string;
    dangerFg: string;
  },
  status: OrderStatus,
): { bg: string; fg: string } {
  switch (status) {
    case "AVAILABLE":
      return { bg: colors.warmBg, fg: colors.warmFg };
    case "ASSIGNED":
    case "PICKING_UP":
    case "PICKED_UP":
      return { bg: colors.warmBg, fg: colors.warmFg };
    case "ON_THE_WAY":
      return { bg: colors.warningBg, fg: colors.warningFg };
    case "DELIVERED":
      return { bg: colors.okBg, fg: colors.okFg };
    case "COMPLETED":
      return { bg: colors.neutralBg, fg: colors.neutralFg };
    case "CANCELLED":
      return { bg: colors.dangerBg, fg: colors.dangerFg };
    default:
      return { bg: colors.neutralBg, fg: colors.neutralFg };
  }
}

const useStyles = createStyles((theme) => ({
  safe: { flex: 1, backgroundColor: theme.background, direction: "rtl" },
  boot: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: theme.brandBg,
  },
  flex: { flex: 1, backgroundColor: theme.background },
  loginScreen: { flex: 1, backgroundColor: theme.brandBg },
  scene: {
    height: 188,
    overflow: "hidden",
    backgroundColor: theme.primaryButton,
    borderBottomLeftRadius: 28,
    borderBottomRightRadius: 28,
  },
  sun: {
    position: "absolute",
    top: 36,
    left: 48,
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: theme.accent,
  },
  horizon: {
    position: "absolute",
    left: 0,
    right: 0,
    bottom: 0,
    height: 78,
    backgroundColor: theme.primaryPressed,
  },
  ridge: {
    position: "absolute",
    left: -12,
    right: -12,
    bottom: 0,
    height: 52,
    backgroundColor: theme.brandBg,
    borderTopLeftRadius: 80,
    borderTopRightRadius: 64,
  },
  road: {
    position: "absolute",
    bottom: 0,
    left: "50%",
    marginLeft: -22,
    width: 0,
    height: 0,
    borderLeftWidth: 22,
    borderRightWidth: 22,
    borderBottomWidth: 72,
    borderLeftColor: "transparent",
    borderRightColor: "transparent",
    borderBottomColor: theme.brandLine,
  },
  lane: {
    position: "absolute",
    bottom: 10,
    left: "50%",
    width: 3,
    height: 36,
    marginLeft: -1,
    backgroundColor: theme.accent,
  },
  loginSheet: {
    paddingHorizontal: 24,
    paddingTop: 22,
    paddingBottom: 28,
  },
  wordmark: {
    color: theme.onPrimary,
    fontSize: 13,
    fontWeight: "700",
    letterSpacing: 2,
    writingDirection: "ltr",
    textAlign: "right",
  },
  wordmarkBro: { color: theme.accent },
  loginBody: {
    flexGrow: 1,
  },
  loginTitle: {
    marginTop: 10,
    color: theme.onPrimary,
    fontSize: 28,
    lineHeight: 36,
    fontWeight: "700",
    writingDirection: "rtl",
    textAlign: "right",
  },
  loginLede: {
    marginTop: 6,
    marginBottom: 20,
    color: theme.brandMuted,
    fontSize: 15,
    lineHeight: 22,
    writingDirection: "rtl",
    textAlign: "right",
  },
  logo: { width: 220, height: 140, alignSelf: "center", resizeMode: "contain" },
  home: { flexGrow: 1, padding: 24, direction: "rtl", alignItems: "stretch" },
  orderCard: {
    alignSelf: "stretch",
    position: "relative",
    overflow: "hidden",
    paddingTop: 36,
    paddingHorizontal: 14,
    paddingBottom: 14,
    borderWidth: 1,
    borderColor: theme.border,
    borderRadius: 16,
    backgroundColor: theme.surface,
    gap: 8,
    shadowColor: theme.shadow,
    shadowOpacity: 0.06,
    shadowRadius: 10,
    shadowOffset: { width: 0, height: 4 },
    elevation: 2,
    direction: "rtl",
  },
  statusBadge: {
    position: "absolute",
    top: 0,
    right: 0,
    maxWidth: "70%",
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderBottomLeftRadius: 12,
    borderTopRightRadius: 15,
  },
  statusBadgeText: {
    fontSize: 12,
    fontWeight: "700",
    writingDirection: "rtl",
    textAlign: "right",
  },
  orderTitle: {
    color: theme.text,
    fontSize: 18,
    fontWeight: "700",
    writingDirection: "rtl",
    textAlign: "right",
  },
  phoneRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "flex-start",
    gap: 10,
  },
  addressRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "flex-start",
    gap: 10,
    flexWrap: "wrap",
  },
  addressText: {
    flexShrink: 1,
  },
  phoneText: {
    color: theme.text,
    fontSize: 16,
    fontWeight: "600",
    writingDirection: "ltr",
    textAlign: "right",
  },
  callButton: {
    minHeight: 36,
    minWidth: 72,
    paddingHorizontal: 12,
    borderRadius: 999,
    backgroundColor: theme.primaryButton,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
  },
  callButtonText: {
    color: theme.onPrimary,
    fontSize: 13,
    fontWeight: "700",
  },
  mapButton: {
    minHeight: 36,
    paddingHorizontal: 12,
    borderRadius: 999,
    backgroundColor: theme.primaryButton,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
    flexShrink: 0,
  },
  mapButtonText: {
    color: theme.onPrimary,
    fontSize: 12,
    fontWeight: "700",
  },
  cardLine: {
    color: theme.text,
    fontSize: 15,
    lineHeight: 22,
    writingDirection: "rtl",
    textAlign: "right",
  },
  cardMeta: {
    color: theme.muted,
    fontSize: 13,
    lineHeight: 20,
    writingDirection: "rtl",
    textAlign: "right",
  },
  feeLine: {
    color: theme.primary,
    fontSize: 14,
    fontWeight: "700",
    writingDirection: "rtl",
    textAlign: "right",
  },
  cardActionBusy: { opacity: 0.8 },
  cardAction: {
    marginTop: 4,
    height: 48,
    borderRadius: 12,
    backgroundColor: theme.primaryButton,
    alignItems: "center",
    justifyContent: "center",
  },
  sectionLabel: {
    marginTop: 4,
    color: theme.text,
    fontSize: 13,
    fontWeight: "700",
    writingDirection: "rtl",
    textAlign: "right",
  },
  itemTitleInput: {
    height: 52,
    borderWidth: 1,
    borderColor: theme.border,
    borderRadius: 10,
    backgroundColor: theme.surface,
    paddingHorizontal: 12,
    color: theme.text,
    fontSize: 15,
    writingDirection: "rtl",
    textAlign: "right",
    textAlignVertical: "center",
  },
  purchaseLines: {
    gap: 6,
  },
  purchaseError: {
    color: theme.dangerFg,
    fontSize: 13,
    fontWeight: "700",
    writingDirection: "rtl",
    textAlign: "right",
  },
  lineInputInvalid: {
    borderColor: theme.dangerFg,
    borderWidth: 1.5,
  },
  itemRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
  },
  itemTitleInputCompact: {
    flex: 1,
    minWidth: 0,
    height: 40,
    borderWidth: 1,
    borderColor: theme.border,
    borderRadius: 8,
    backgroundColor: theme.surface,
    paddingHorizontal: 8,
    color: theme.text,
    fontSize: 13,
    writingDirection: "rtl",
    textAlign: "right",
    textAlignVertical: "center",
  },
  priceInputCompact: {
    width: 88,
    height: 40,
    borderWidth: 1,
    borderColor: theme.border,
    borderRadius: 8,
    backgroundColor: theme.surface,
    paddingHorizontal: 8,
    color: theme.text,
    fontSize: 13,
    textAlign: "left",
    writingDirection: "ltr",
    textAlignVertical: "center",
  },
  itemRemoveBtn: {
    width: 32,
    height: 40,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 8,
  },
  addLineBtn: {
    alignSelf: "flex-start",
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingVertical: 6,
    paddingHorizontal: 10,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: theme.border,
    backgroundColor: theme.surface,
    marginTop: 4,
    marginBottom: 8,
  },
  addLineText: {
    color: theme.primary,
    fontSize: 13,
    fontWeight: "700",
    writingDirection: "rtl",
  },
  itemBox: {
    borderWidth: 1,
    borderColor: theme.border,
    borderRadius: 12,
    backgroundColor: theme.warmBg,
    paddingHorizontal: 12,
    paddingVertical: 10,
    gap: 8,
  },
  itemTitle: {
    color: theme.text,
    fontSize: 15,
    fontWeight: "600",
    writingDirection: "rtl",
    textAlign: "right",
  },
  itemPrice: {
    color: theme.primary,
    fontSize: 15,
    fontWeight: "700",
    writingDirection: "rtl",
    textAlign: "right",
  },
  priceInput: {
    height: 52,
    borderWidth: 1,
    borderColor: theme.border,
    borderRadius: 10,
    backgroundColor: theme.surface,
    paddingHorizontal: 12,
    color: theme.text,
    fontSize: 16,
    textAlign: "left",
    writingDirection: "ltr",
    textAlignVertical: "center",
  },
  invoiceBox: {
    marginTop: 4,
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
    fontWeight: "600",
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
  kicker: {
    marginTop: 12,
    color: theme.primary,
    fontSize: 14,
    fontWeight: "700",
    writingDirection: "rtl",
    textAlign: "right",
  },
  title: {
    marginTop: 8,
    color: theme.text,
    fontSize: 28,
    fontWeight: "700",
    writingDirection: "rtl",
    textAlign: "right",
    alignSelf: "stretch",
  },
  body: {
    marginTop: 8,
    marginBottom: 16,
    color: theme.muted,
    fontSize: 16,
    lineHeight: 24,
    writingDirection: "rtl",
    textAlign: "right",
    alignSelf: "stretch",
  },
  error: {
    marginBottom: 16,
    padding: 12,
    borderRadius: 12,
    backgroundColor: theme.dangerBg,
    color: theme.dangerFg,
    writingDirection: "rtl",
    textAlign: "right",
  },
  fieldError: {
    marginTop: -8,
    marginBottom: 16,
    color: theme.brandDanger,
    fontWeight: "600",
    writingDirection: "rtl",
    textAlign: "right",
  },
  label: {
    marginBottom: 8,
    color: theme.brandText,
    fontWeight: "600",
    writingDirection: "rtl",
    textAlign: "right",
  },
  input: {
    height: 52,
    marginBottom: 14,
    paddingHorizontal: 14,
    borderWidth: 1,
    borderColor: theme.brandFieldBorder,
    borderRadius: 10,
    backgroundColor: theme.brandField,
    color: theme.brandFieldText,
    fontSize: 16,
  },
  inputFocused: { borderColor: theme.primary },
  inputInvalid: { borderColor: theme.secondary },
  passwordInput: { paddingRight: 56 },
  toggle: {
    position: "absolute",
    right: 4,
    top: 2,
    width: 48,
    height: 48,
    alignItems: "center",
    justifyContent: "center",
  },
  button: {
    height: 52,
    marginTop: 6,
    borderRadius: 999,
    backgroundColor: theme.primaryButton,
    alignItems: "center",
    justifyContent: "center",
  },
  buttonPressed: { backgroundColor: theme.primaryPressed },
  loginNote: {
    marginTop: 16,
    color: theme.brandMuted,
    fontSize: 13,
    writingDirection: "rtl",
    textAlign: "right",
  },
  buttonBusy: { opacity: 0.7 },
  buttonText: {
    color: theme.onPrimary,
    fontSize: 16,
    fontWeight: "700",
    textAlign: "center",
    textAlignVertical: "center",
    lineHeight: 22,
  },
  quiet: {
    marginTop: 24,
    height: 48,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: theme.border,
    backgroundColor: theme.surface,
    alignItems: "center",
    justifyContent: "center",
  },
  quietText: { color: theme.text, fontWeight: "700" },
  locationGate: {
    flex: 1,
    backgroundColor: theme.background,
    justifyContent: "center",
    paddingHorizontal: 24,
    gap: 14,
  },
  locationGateTitle: {
    color: theme.text,
    fontSize: 22,
    fontWeight: "800",
    writingDirection: "rtl",
    textAlign: "right",
  },
  locationGateMessage: {
    color: theme.muted,
    fontSize: 15,
    lineHeight: 24,
    writingDirection: "rtl",
    textAlign: "right",
  },
  duty: { alignSelf: "stretch", marginTop: 8, gap: 8 },
  capacityTrack: {
    alignSelf: "stretch",
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    height: 16,
    marginTop: 10,
  },
  capacitySegment: {
    flex: 1,
    height: "100%",
    borderRadius: 999,
    backgroundColor: theme.border,
  },
  capacitySegmentFilled: {
    backgroundColor: theme.primaryButton,
  },
  statHero: {
    alignSelf: "stretch",
    alignItems: "stretch",
    borderRadius: 18,
    borderWidth: 1,
    borderColor: theme.warmBorder,
    backgroundColor: theme.warmBg,
    paddingHorizontal: 16,
    paddingVertical: 18,
    gap: 4,
  },
  statHeroLabel: {
    width: "100%",
    color: theme.text,
    fontSize: 15,
    fontWeight: "700",
    writingDirection: "rtl",
    textAlign: "right",
  },
  statHeroValue: {
    width: "100%",
    color: theme.primary,
    fontSize: 28,
    fontWeight: "800",
    writingDirection: "ltr",
    textAlign: "right",
  },
  statHeroHint: {
    width: "100%",
    color: theme.muted,
    fontSize: 13,
    writingDirection: "rtl",
    textAlign: "right",
  },
  statGrid: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 8,
  },
  statCard: {
    width: "48%",
    flexGrow: 1,
    alignItems: "stretch",
    borderRadius: 14,
    borderWidth: 1,
    borderColor: theme.border,
    backgroundColor: theme.surface,
    paddingHorizontal: 12,
    paddingVertical: 12,
    gap: 4,
  },
  statLabel: {
    width: "100%",
    color: theme.muted,
    fontSize: 12,
    fontWeight: "600",
    writingDirection: "rtl",
    textAlign: "right",
  },
  statValue: {
    width: "100%",
    color: theme.text,
    fontSize: 18,
    fontWeight: "700",
    writingDirection: "ltr",
    textAlign: "right",
  },
  mineTabs: {
    flexDirection: "row",
    flexWrap: "wrap",
    justifyContent: "flex-start",
    gap: 8,
    width: "100%",
  },
  mineTab: {
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: theme.border,
    backgroundColor: theme.surface,
  },
  mineTabOn: {
    backgroundColor: theme.warmBg,
    borderColor: theme.primary,
  },
  mineTabText: {
    color: theme.muted,
    fontSize: 13,
    fontWeight: "700",
    writingDirection: "rtl",
    textAlign: "right",
  },
  mineTabTextOn: { color: theme.primary },
  activeOrdersPanel: {
    width: "100%",
    gap: 12,
    alignItems: "stretch",
  },
  customerTabs: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    paddingVertical: 2,
  },
  customerTab: {
    maxWidth: 140,
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: theme.border,
    backgroundColor: theme.surface,
    position: "relative",
  },
  customerTabOn: {
    backgroundColor: theme.warmBg,
    borderColor: theme.primary,
  },
  purchaseEditDot: {
    position: "absolute",
    top: 4,
    start: 6,
    width: 9,
    height: 9,
    borderRadius: 5,
    backgroundColor: theme.dangerStrong,
    borderWidth: 1.5,
    borderColor: theme.surface,
    zIndex: 2,
  },
  customerTabText: {
    color: theme.muted,
    fontSize: 13,
    fontWeight: "700",
    writingDirection: "rtl",
    textAlign: "center",
  },
  customerTabTextOn: { color: theme.primary },
  dutyRow: { flexDirection: "row", gap: 8 },
  dutyButton: {
    flex: 1,
    height: 48,
    borderRadius: 8,
    backgroundColor: theme.muted,
    alignItems: "center",
    justifyContent: "center",
  },
  dutyButtonOn: { backgroundColor: theme.primaryButton },
  captainScreen: { flex: 1, direction: "rtl", backgroundColor: theme.background },
  captainMainPane: { flex: 1 },
  chromeHidden: { display: "none" },
  noticeList: { gap: 8, paddingHorizontal: 16, paddingTop: 12, direction: "rtl" },
  notice: {
    borderRadius: 16,
    borderWidth: 1,
    borderColor: theme.accent,
    backgroundColor: theme.warmBg,
    paddingHorizontal: 14,
    paddingVertical: 12,
    gap: 4,
  },
  noticeTitle: {
    color: theme.text,
    fontWeight: "700",
    writingDirection: "rtl",
    textAlign: "right",
  },
  noticeBody: {
    color: theme.text,
    writingDirection: "rtl",
    textAlign: "right",
  },
  captainHome: {},
  dock: {
    position: "absolute",
    left: 16,
    right: 16,
    bottom: 0,
    height: 76,
    zIndex: 30,
    elevation: 30,
    flexDirection: "row",
    alignItems: "center",
    borderRadius: 28,
    borderWidth: 1,
    borderColor: theme.border,
    backgroundColor: theme.surface,
    shadowColor: theme.shadow,
    shadowOpacity: 0.12,
    shadowRadius: 16,
    shadowOffset: { width: 0, height: 8 },
  },
  dockButton: {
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
    overflow: "visible",
  },
  dockPulseHost: {
    ...StyleSheet.absoluteFillObject,
    alignItems: "center",
    justifyContent: "center",
    overflow: "visible",
  },
  dockPulseRing: {
    position: "absolute",
    width: 36,
    height: 36,
    borderRadius: 18,
    borderWidth: 2,
    borderColor: theme.primary,
    backgroundColor: theme.primaryWash,
    shadowColor: theme.primary,
    shadowOpacity: 0.55,
    shadowRadius: 10,
    shadowOffset: { width: 0, height: 0 },
    elevation: 4,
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
  dockPressed: { opacity: 0.6 },
  dockLabel: {
    color: theme.muted,
    fontSize: 11,
    fontWeight: "700",
    textAlign: "center",
    lineHeight: 16,
  },
  dockLabelOn: { color: theme.primary },
  dutyError: {
    color: theme.dangerFg,
    fontWeight: "600",
    writingDirection: "rtl",
    textAlign: "right",
  },
}));
