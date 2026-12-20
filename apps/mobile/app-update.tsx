import { Ionicons } from "@expo/vector-icons";
import Constants from "expo-constants";
import { requireOptionalNativeModule } from "expo-modules-core";
import * as SecureStore from "expo-secure-store";
import { useCallback, useEffect, useState } from "react";
import {
  AppState,
  Linking,
  Modal,
  Platform,
  Pressable,
  Text,
  View,
} from "react-native";
import {
  SafeAreaView,
  useSafeAreaInsets,
} from "react-native-safe-area-context";
import { apiUrl } from "./session";
import { createStyles, useTheme } from "./theme";

type Policy = {
  minVersion: string;
  androidUrl: string;
  iosUrl: string;
  latestAndroidVersion: string;
  latestAndroidNotes: string;
  latestIosVersion: string;
  latestIosNotes: string;
};

type Progress = {
  phase: "downloading" | "installing" | "done" | "error";
  percent: number;
  message: string;
  localApkUri?: string | null;
};

const FLAG_GRANT_READ_URI_PERMISSION = 0x00000001;
const APK_MIME = "application/vnd.android.package-archive";

export function currentAppVersion(): string {
  return Constants.expoConfig?.version?.trim() || "0.0.0";
}

function parts(value: string): number[] {
  return value.split(/[.+-]/).map((part) => {
    const n = Number.parseInt(part, 10);
    return Number.isFinite(n) ? n : 0;
  });
}

export function isAppVersionBelowMin(
  currentVersion: string,
  minVersion: string,
): boolean {
  const min = minVersion.trim();
  if (!min || min === "0.0.0") {
    return false;
  }
  const current = parts(currentVersion.trim() || "0.0.0");
  const required = parts(min);
  const len = Math.max(current.length, required.length);
  for (let i = 0; i < len; i += 1) {
    const diff = (current[i] ?? 0) - (required[i] ?? 0);
    if (diff !== 0) {
      return diff < 0;
    }
  }
  return false;
}

function latestOf(policy: Policy): { version: string; notes: string; url: string } {
  if (Platform.OS === "ios") {
    return {
      version: policy.latestIosVersion.trim(),
      notes: policy.latestIosNotes.trim(),
      url: policy.iosUrl.trim(),
    };
  }
  return {
    version: policy.latestAndroidVersion.trim(),
    notes: policy.latestAndroidNotes.trim(),
    url: policy.androidUrl.trim(),
  };
}

async function fetchPolicy(): Promise<Policy | null> {
  try {
    const response = await fetch(`${apiUrl()}/app-config`);
    if (!response.ok) {
      return null;
    }
    const body: unknown = await response.json();
    if (
      !body ||
      typeof body !== "object" ||
      !("policy" in body) ||
      !body.policy ||
      typeof body.policy !== "object"
    ) {
      return null;
    }
    const policy = body.policy as Partial<Policy>;
    if (typeof policy.minVersion !== "string") {
      return null;
    }
    return {
      minVersion: policy.minVersion,
      androidUrl: policy.androidUrl ?? "",
      iosUrl: policy.iosUrl ?? "",
      latestAndroidVersion: policy.latestAndroidVersion ?? "",
      latestAndroidNotes: policy.latestAndroidNotes ?? "",
      latestIosVersion: policy.latestIosVersion ?? "",
      latestIosNotes: policy.latestIosNotes ?? "",
    };
  } catch {
    return null;
  }
}

async function startAndroidActivity(
  action: string,
  params?: { data?: string; type?: string; flags?: number },
): Promise<void> {
  // Importing expo-intent-launcher calls requireNativeModule and crashes the
  // process when the release APK was built without that native module.
  if (requireOptionalNativeModule("ExpoIntentLauncher") == null) {
    throw new Error("تعذر فتح شاشة التثبيت في هذه النسخة");
  }
  const IntentLauncher = await import("expo-intent-launcher");
  await IntentLauncher.startActivityAsync(action, params);
}

async function openUnknownSourcesSettings(): Promise<void> {
  const pkg = (Constants.expoConfig?.android?.package || "").trim();
  const data = pkg ? `package:${pkg}` : undefined;
  const attempts = [
    "android.settings.MANAGE_UNKNOWN_APP_SOURCES",
    "android.settings.APPLICATION_DETAILS_SETTINGS",
  ];
  for (const action of attempts) {
    try {
      await startAndroidActivity(action, { data });
      return;
    } catch {
      // try the next settings screen
    }
  }
  await Linking.openSettings();
}

async function openAndroidApkInstaller(localApkUri: string): Promise<boolean> {
  const { getContentUriAsync, getInfoAsync } = await import(
    "expo-file-system/legacy"
  );
  const info = await getInfoAsync(localApkUri);
  if (!info.exists) {
    throw new Error("ملف التحديث غير موجود — أعد التحميل");
  }
  const contentUri = await getContentUriAsync(localApkUri);
  let leftApp = false;
  const sub = AppState.addEventListener("change", (state) => {
    if (state === "inactive" || state === "background") {
      leftApp = true;
    }
  });
  const startedAt = Date.now();
  try {
    await startAndroidActivity("android.intent.action.VIEW", {
      data: contentUri,
      type: APK_MIME,
      flags: FLAG_GRANT_READ_URI_PERMISSION,
    });
  } finally {
    sub.remove();
  }
  return leftApp || Date.now() - startedAt >= 900;
}

async function downloadAndInstallAndroidApk(
  downloadUrl: string,
  onProgress: (progress: Progress) => void,
): Promise<string> {
  const { createDownloadResumable, documentDirectory, deleteAsync, getInfoAsync } =
    await import("expo-file-system/legacy");
  if (!documentDirectory) {
    throw new Error("تعذر الوصول لمجلد التخزين");
  }
  const target = `${documentDirectory}app-update.apk`;
  try {
    await deleteAsync(target, { idempotent: true });
  } catch {
    // ignore
  }
  onProgress({
    phase: "downloading",
    percent: 0,
    message: "جارٍ تحميل التحديث...",
  });
  const resumable = createDownloadResumable(
    downloadUrl,
    target,
    {},
    ({ totalBytesWritten, totalBytesExpectedToWrite }) => {
      const total = totalBytesExpectedToWrite > 0 ? totalBytesExpectedToWrite : 0;
      const percent =
        total > 0 ? Math.min(99, Math.round((totalBytesWritten / total) * 100)) : 0;
      onProgress({
        phase: "downloading",
        percent,
        message: total > 0 ? `جارٍ التحميل ${percent}%` : "جارٍ التحميل...",
      });
    },
  );
  const result = await resumable.downloadAsync();
  const uri = result?.uri ?? target;
  const info = await getInfoAsync(uri);
  if (!info.exists) {
    throw new Error("تعذر حفظ ملف التحديث");
  }
  onProgress({
    phase: "installing",
    percent: 100,
    message: "جارٍ فتح شاشة التثبيت...",
    localApkUri: uri,
  });
  const opened = await openAndroidApkInstaller(uri);
  if (!opened) {
    throw new Error(
      "فعّل «السماح» بتثبيت التطبيقات من هذا المصدر، ثم اضغط «فتح التثبيت».",
    );
  }
  onProgress({
    phase: "done",
    percent: 100,
    message: "اتبع شاشة النظام لإكمال التثبيت",
    localApkUri: uri,
  });
  return uri;
}

function VersionRows({
  current,
  targetLabel,
  target,
}: {
  current: string;
  targetLabel: string;
  target: string;
}) {
  const styles = useStyles();
  return (
    <View style={styles.versions}>
      <View style={styles.versionRow}>
        <Text style={styles.versionLabel}>نسختك الحالية</Text>
        <Text style={styles.versionValue}>{current || "—"}</Text>
      </View>
      <View style={styles.versionRow}>
        <Text style={styles.versionLabel}>{targetLabel}</Text>
        <Text style={styles.versionValue}>{target || "—"}</Text>
      </View>
    </View>
  );
}

function useInstaller() {
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState<Progress | null>(null);
  const [localApkUri, setLocalApkUri] = useState<string | null>(null);

  const start = useCallback(async (url: string) => {
    if (!url && !localApkUri) {
      return;
    }
    setBusy(true);
    try {
      if (Platform.OS === "ios") {
        if (!url) {
          return;
        }
        await Linking.openURL(url);
        setProgress({ phase: "done", percent: 100, message: "تم فتح رابط التحديث" });
        return;
      }
      const existing = localApkUri;
      if (existing) {
        setProgress({
          phase: "installing",
          percent: 100,
          message: "جارٍ فتح شاشة التثبيت...",
          localApkUri: existing,
        });
        const opened = await openAndroidApkInstaller(existing);
        if (!opened) {
          await openUnknownSourcesSettings().catch(() => undefined);
          setProgress({
            phase: "error",
            percent: 100,
            message: "فعّل السماح من الإعدادات ثم ارجع واضغط «فتح التثبيت».",
            localApkUri: existing,
          });
          return;
        }
        setProgress({
          phase: "done",
          percent: 100,
          message: "اتبع شاشة النظام لإكمال التثبيت",
          localApkUri: existing,
        });
        return;
      }
      const uri = await downloadAndInstallAndroidApk(url, (next) => {
        setProgress(next);
        if (next.localApkUri) {
          setLocalApkUri(next.localApkUri);
        }
      });
      setLocalApkUri(uri);
    } catch (error) {
      const message = error instanceof Error ? error.message : "فشل التحديث";
      setProgress((prev) => ({
        phase: "error",
        percent: prev?.percent ?? 0,
        message,
        localApkUri: prev?.localApkUri ?? localApkUri,
      }));
    } finally {
      setBusy(false);
    }
  }, [localApkUri]);

  return { busy, progress, localApkUri, start };
}

export function ForceUpdateGate() {
  const theme = useTheme();
  const styles = useStyles();
  const current = currentAppVersion();
  const [blocked, setBlocked] = useState(false);
  const [required, setRequired] = useState("");
  const [url, setUrl] = useState("");
  const installer = useInstaller();

  const check = useCallback(async () => {
    const policy = await fetchPolicy();
    if (!policy) {
      return;
    }
    setRequired(policy.minVersion);
    setUrl(latestOf(policy).url);
    setBlocked(isAppVersionBelowMin(current, policy.minVersion));
  }, [current]);

  useEffect(() => {
    void check();
    const sub = AppState.addEventListener("change", (state) => {
      if (state === "active") {
        void check();
      }
    });
    const timer = setInterval(() => {
      void check();
    }, 60_000);
    return () => {
      sub.remove();
      clearInterval(timer);
    };
  }, [check]);

  if (!blocked) {
    return null;
  }
  const ready = Boolean(installer.localApkUri);
  return (
    <Modal visible animationType="fade" onRequestClose={() => undefined}>
      <SafeAreaView style={styles.overlay}>
        <View style={styles.card}>
          <Ionicons name="cloud-download-outline" size={36} color={theme.primary} />
          <Text style={styles.title}>يجب تحديث التطبيق</Text>
          <Text style={styles.subtitle}>
            هذه النسخة لم تعد مدعومة. حدّث للمتابعة.
          </Text>
          <VersionRows current={current} targetLabel="النسخة المطلوبة" target={required} />
          {installer.progress ? (
            <Text style={styles.hint}>{installer.progress.message}</Text>
          ) : null}
          {url || ready ? (
            <Pressable
              style={styles.primary}
              disabled={installer.busy}
              onPress={() => void installer.start(url)}
            >
              <Text style={styles.primaryText}>
                {installer.busy
                  ? installer.progress?.message ?? "جارٍ التحديث"
                  : ready
                    ? "فتح التثبيت"
                    : "تحديث الآن"}
              </Text>
            </Pressable>
          ) : (
            <Text style={styles.hint}>تواصل مع الإدارة لتحميل أحدث نسخة.</Text>
          )}
          {Platform.OS === "android" ? (
            <Pressable
              style={styles.secondary}
              onPress={() => void openUnknownSourcesSettings()}
            >
              <Text style={styles.secondaryText}>السماح بتثبيت التطبيقات</Text>
            </Pressable>
          ) : null}
        </View>
      </SafeAreaView>
    </Modal>
  );
}

export function OptionalUpdateBanner() {
  const styles = useStyles();
  const insets = useSafeAreaInsets();
  const current = currentAppVersion();
  const [visible, setVisible] = useState(false);
  const [version, setVersion] = useState("");
  const [notes, setNotes] = useState("");
  const [url, setUrl] = useState("");
  const installer = useInstaller();
  const updating =
    installer.busy ||
    installer.progress?.phase === "downloading" ||
    installer.progress?.phase === "installing" ||
    installer.progress?.phase === "done";

  const check = useCallback(async () => {
    const policy = await fetchPolicy();
    if (!policy) {
      return;
    }
    if (isAppVersionBelowMin(current, policy.minVersion)) {
      setVisible(false);
      return;
    }
    const latest = latestOf(policy);
    if (!latest.version || !latest.url || !isAppVersionBelowMin(current, latest.version)) {
      setVisible(false);
      return;
    }
    const dismissed = await SecureStore.getItemAsync(
      `optional-update-${latest.version}`,
    ).catch(() => null);
    if (dismissed === "1") {
      setVisible(false);
      return;
    }
    setVersion(latest.version);
    setNotes(latest.notes);
    setUrl(latest.url);
    setVisible(true);
  }, [current]);

  useEffect(() => {
    void check();
    const sub = AppState.addEventListener("change", (state) => {
      if (state === "active") {
        void check();
      }
    });
    return () => sub.remove();
  }, [check]);

  if (!visible) {
    return null;
  }
  return (
    <View
      pointerEvents="box-none"
      style={[styles.bannerHost, { paddingTop: insets.top }]}
    >
      <View style={styles.banner}>
        <Text style={styles.bannerTitle}>يتوفر تحديث {version}</Text>
        {notes ? <Text style={styles.hint}>{notes}</Text> : null}
        {installer.progress ? (
          <Text style={styles.hint}>{installer.progress.message}</Text>
        ) : null}
        {updating ? null : (
          <View style={styles.bannerActions}>
            <Pressable
              style={styles.bannerButton}
              accessibilityRole="button"
              accessibilityLabel="تحديث"
              onPress={() => void installer.start(url)}
            >
              <Text style={styles.primaryText}>تحديث</Text>
            </Pressable>
            <Pressable
              style={styles.bannerLater}
              accessibilityRole="button"
              accessibilityLabel="لاحقًا"
              onPress={() => {
                setVisible(false);
                void SecureStore.setItemAsync(
                  `optional-update-${version}`,
                  "1",
                ).catch(() => undefined);
              }}
            >
              <Text style={styles.secondaryText}>لاحقًا</Text>
            </Pressable>
          </View>
        )}
      </View>
    </View>
  );
}

export function ManualUpdateModal({ onClose }: { onClose: () => void }) {
  const styles = useStyles();
  const current = currentAppVersion();
  const [latest, setLatest] = useState("");
  const [notes, setNotes] = useState("");
  const [url, setUrl] = useState("");
  const [message, setMessage] = useState("جارٍ التحقق...");
  const installer = useInstaller();

  useEffect(() => {
    void fetchPolicy().then((policy) => {
      if (!policy) {
        setMessage("تعذر التحقق من التحديث. تأكد من الاتصال.");
        return;
      }
      const next = latestOf(policy);
      setLatest(next.version);
      setNotes(next.notes);
      setUrl(next.url);
      if (!next.version || !isAppVersionBelowMin(current, next.version)) {
        setMessage("أنت على أحدث نسخة.");
        return;
      }
      setMessage(next.notes || "تتوفر نسخة أحدث.");
    });
  }, [current]);

  const canUpdate = Boolean(url) && isAppVersionBelowMin(current, latest);
  return (
    <Modal visible animationType="fade" transparent onRequestClose={onClose}>
      <View style={styles.scrim}>
        <View style={styles.card}>
          <Text style={styles.title}>التحقق من التحديث</Text>
          <VersionRows
            current={current}
            targetLabel="أحدث نسخة"
            target={latest || "—"}
          />
          <Text style={styles.hint}>{installer.progress?.message ?? message}</Text>
          {notes && canUpdate ? <Text style={styles.hint}>{notes}</Text> : null}
          {canUpdate ? (
            <Pressable
              style={styles.primary}
              disabled={installer.busy}
              onPress={() => void installer.start(url)}
            >
              <Text style={styles.primaryText}>
                {installer.localApkUri ? "فتح التثبيت" : "تحديث الآن"}
              </Text>
            </Pressable>
          ) : null}
          <Pressable style={styles.secondary} onPress={onClose}>
            <Text style={styles.secondaryText}>إغلاق</Text>
          </Pressable>
        </View>
      </View>
    </Modal>
  );
}

const useStyles = createStyles((theme) => ({
  overlay: {
    flex: 1,
    backgroundColor: theme.background,
    justifyContent: "center",
    padding: 20,
  },
  scrim: {
    flex: 1,
    backgroundColor: theme.scrim,
    justifyContent: "center",
    padding: 20,
  },
  card: {
    backgroundColor: theme.surface,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: theme.border,
    padding: 20,
    gap: 10,
  },
  title: {
    fontFamily: theme.fontBold,
    fontSize: 20,
    color: theme.text,
    textAlign: "right",
  },
  subtitle: {
    fontFamily: theme.fontRegular,
    fontSize: 15,
    color: theme.muted,
    textAlign: "right",
    lineHeight: 22,
  },
  versions: { gap: 6 },
  versionRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    gap: 12,
  },
  versionLabel: {
    fontFamily: theme.fontMedium,
    color: theme.muted,
    textAlign: "right",
  },
  versionValue: {
    fontFamily: theme.fontBold,
    color: theme.text,
  },
  hint: {
    fontFamily: theme.fontRegular,
    color: theme.muted,
    textAlign: "right",
    lineHeight: 20,
  },
  primary: {
    backgroundColor: theme.primaryButton,
    borderRadius: 12,
    minHeight: 46,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 12,
  },
  primaryText: {
    color: theme.onPrimary,
    fontFamily: theme.fontBold,
    fontSize: 15,
  },
  secondary: {
    minHeight: 42,
    alignItems: "center",
    justifyContent: "center",
  },
  secondaryText: {
    color: theme.primary,
    fontFamily: theme.fontBold,
  },
  bannerHost: {
    position: "absolute",
    top: 0,
    left: 0,
    right: 0,
    zIndex: 50,
    elevation: 50,
    paddingHorizontal: 12,
    paddingBottom: 8,
  },
  banner: {
    marginTop: 8,
    padding: 12,
    borderRadius: 14,
    backgroundColor: theme.warmBg,
    borderWidth: 1,
    borderColor: theme.warmBorder,
    gap: 8,
  },
  bannerTitle: {
    fontFamily: theme.fontBold,
    color: theme.text,
    textAlign: "right",
  },
  bannerActions: { flexDirection: "row", gap: 8 },
  bannerButton: {
    flex: 1,
    backgroundColor: theme.primaryButton,
    borderRadius: 12,
    minHeight: 48,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 12,
  },
  bannerLater: {
    flex: 1,
    minHeight: 48,
    alignItems: "center",
    justifyContent: "center",
  },
}));
