import { normalizePhone } from "@delivery/shared";
import * as FileSystem from "expo-file-system/legacy";
import * as IntentLauncher from "expo-intent-launcher";
import {
  useEffect,
  useRef,
  useState,
  type ReactElement,
} from "react";
import {
  ActivityIndicator,
  Linking,
  Modal,
  Platform,
  StyleSheet,
  View,
} from "react-native";
import { captureRef } from "react-native-view-shot";
import { InvoiceCard } from "./InvoiceCard";
import { Text } from "./typography";

export type InvoiceShareItem = {
  description: string;
  lineAmount: string;
};

export type InvoiceShareInput = {
  code: string;
  customerName: string | null;
  customerPhone: string;
  items: InvoiceShareItem[];
  purchasesTotal: string;
  deliveryFee: string | null;
  customerTotal: string | null;
};

type ShareJob = {
  input: InvoiceShareInput;
  resolve: (note: string) => void;
  reject: (error: Error) => void;
};

type ShareRunner = (input: InvoiceShareInput) => Promise<string>;

const FLAG_GRANT_READ_URI_PERMISSION = 1;
const FLAG_ACTIVITY_NEW_TASK = 268435456;

let shareRunner: ShareRunner | null = null;

export function whatsappPhone(phone: string): string | null {
  const digits = normalizePhone(phone);
  if (!digits) {
    return null;
  }
  if (digits.startsWith("963")) {
    return digits;
  }
  if (digits.startsWith("0")) {
    return `963${digits.slice(1)}`;
  }
  if (digits.length === 9) {
    return `963${digits}`;
  }
  return digits;
}

function greetingText(input: InvoiceShareInput): string {
  const greetingName = input.customerName?.trim();
  return greetingName
    ? `مرحباً ${greetingName}، فاتورة طلبك ${input.code} من DELIVERY BRO`
    : `مرحباً، فاتورة طلبك ${input.code} من DELIVERY BRO`;
}

function asFileUri(uri: string): string {
  if (uri.startsWith("file://") || uri.startsWith("content://")) {
    return uri;
  }
  return `file://${uri}`;
}

async function openCustomerChat(phone: string, text: string): Promise<void> {
  const appUrl = `whatsapp://send?phone=${phone}&text=${encodeURIComponent(text)}`;
  const webUrl = `https://wa.me/${phone}?text=${encodeURIComponent(text)}`;
  const canOpen = await Linking.canOpenURL(appUrl);
  await Linking.openURL(canOpen ? appUrl : webUrl);
}

async function openWhatsAppWithImage(
  fileUri: string,
  phone: string,
): Promise<boolean> {
  if (Platform.OS !== "android") {
    return false;
  }

  const contentUri = await FileSystem.getContentUriAsync(asFileUri(fileUri));
  const packages = ["com.whatsapp", "com.whatsapp.w4b"];
  const attempts: {
    type: string;
    flags: number;
    packageName: string;
    data?: string;
    extra: Record<string, string>;
  }[] = [
    {
      type: "image/png",
      flags: FLAG_GRANT_READ_URI_PERMISSION | FLAG_ACTIVITY_NEW_TASK,
      packageName: "",
      data: contentUri,
      extra: {
        "android.intent.extra.STREAM": contentUri,
        jid: `${phone}@s.whatsapp.net`,
      },
    },
    {
      type: "image/*",
      flags: FLAG_GRANT_READ_URI_PERMISSION | FLAG_ACTIVITY_NEW_TASK,
      packageName: "",
      extra: {
        "android.intent.extra.STREAM": contentUri,
        jid: `${phone}@s.whatsapp.net`,
      },
    },
  ];

  for (const packageName of packages) {
    for (const base of attempts) {
      try {
        await IntentLauncher.startActivityAsync("android.intent.action.SEND", {
          ...base,
          packageName,
        });
        return true;
      } catch {
        // try next combination
      }
    }
  }
  return false;
}

async function copyImageToClipboard(fileUri: string): Promise<boolean> {
  try {
    // Optional in Expo Go — may be unavailable until the package is linked.
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const Clipboard = require("expo-clipboard") as {
      setImageAsync?: (base64: string) => Promise<void>;
    };
    if (typeof Clipboard.setImageAsync !== "function") {
      return false;
    }
    const base64 = await FileSystem.readAsStringAsync(asFileUri(fileUri), {
      encoding: FileSystem.EncodingType.Base64,
    });
    await Clipboard.setImageAsync(base64);
    return true;
  } catch {
    return false;
  }
}

async function shareCapturedImage(
  uri: string,
  input: InvoiceShareInput,
): Promise<string> {
  const phone = whatsappPhone(input.customerPhone);
  if (!phone) {
    throw new Error("رقم هاتف الزبون غير صالح لواتساب");
  }

  const text = greetingText(input);
  const filename = `فاتورة-${input.code}.png`;
  let fileUri = asFileUri(uri);
  if (FileSystem.cacheDirectory) {
    const target = `${FileSystem.cacheDirectory}${filename}`;
    await FileSystem.copyAsync({ from: fileUri, to: target });
    fileUri = target;
  }

  const openedWithImage = await openWhatsAppWithImage(fileUri, phone);
  if (openedWithImage) {
    return "تم فتح محادثة الزبون في واتساب مع صورة الفاتورة";
  }

  const copied = await copyImageToClipboard(fileUri);
  await openCustomerChat(phone, text);
  if (copied) {
    return "تم فتح محادثة الزبون ونسخ صورة الفاتورة — الصقها في المحادثة";
  }

  throw new Error(
    "تعذر إرفاق صورة الفاتورة بواتساب تلقائياً. تأكد من تثبيت واتساب",
  );
}

export async function sendInvoiceViaWhatsApp(
  input: InvoiceShareInput,
): Promise<string> {
  if (!shareRunner) {
    throw new Error("نظام مشاركة الفاتورة غير جاهز");
  }
  return shareRunner(input);
}

/** Mount once under the controller shell to capture invoice images. */
export function InvoiceShareHost(): ReactElement {
  const [job, setJob] = useState<ShareJob | null>(null);
  const [ready, setReady] = useState(false);
  const cardRef = useRef<View>(null);

  useEffect(() => {
    shareRunner = (input) =>
      new Promise<string>((resolve, reject) => {
        setReady(false);
        setJob({ input, resolve, reject });
      });
    return () => {
      shareRunner = null;
    };
  }, []);

  useEffect(() => {
    if (!job || !ready) {
      return;
    }
    let cancelled = false;
    const timer = setTimeout(() => {
      void (async () => {
        try {
          const uri = await captureRef(cardRef, {
            format: "png",
            quality: 1,
            result: "tmpfile",
            width: 720,
            fileName: `invoice-${job.input.code}`,
          });
          if (cancelled) {
            return;
          }
          const note = await shareCapturedImage(uri, job.input);
          job.resolve(note);
        } catch (error) {
          job.reject(
            error instanceof Error
              ? error
              : new Error("تعذر إنشاء صورة الفاتورة"),
          );
        } finally {
          if (!cancelled) {
            setJob(null);
            setReady(false);
          }
        }
      })();
    }, 250);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [job, ready]);

  return (
    <Modal visible={job !== null} transparent animationType="fade">
      <View style={styles.overlay}>
        {job ? (
          <View
            ref={cardRef}
            collapsable={false}
            style={styles.capture}
            onLayout={() => setReady(true)}
          >
            <InvoiceCard input={job.input} />
          </View>
        ) : null}
        <View style={styles.busy}>
          <ActivityIndicator color="#ffffff" size="large" />
          <Text style={styles.overlayText}>جاري تجهيز الفاتورة…</Text>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  overlay: {
    flex: 1,
    backgroundColor: "rgba(23,23,23,0.72)",
    alignItems: "center",
    justifyContent: "center",
    padding: 24,
  },
  capture: {
    position: "absolute",
    top: 24,
    alignSelf: "center",
    backgroundColor: "#fff7ed",
  },
  busy: {
    zIndex: 2,
    alignItems: "center",
    gap: 12,
    padding: 16,
    borderRadius: 16,
    backgroundColor: "rgba(23,23,23,0.55)",
  },
  overlayText: {
    color: "#ffffff",
    fontSize: 15,
    fontWeight: "700",
  },
});
