import { normalizePhone } from "@delivery/shared";
import * as FileSystem from "expo-file-system/legacy";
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
  Pressable,
  View,
} from "react-native";
import { captureRef } from "react-native-view-shot";
import { InvoiceCard } from "./InvoiceCard";
import {
  listWhatsAppTargets,
  shareWhatsAppImage,
  shareWhatsAppText,
  type WhatsAppTarget,
} from "./modules/whatsapp-share";
import { createStyles, useTheme } from "./theme";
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
  waitFee?: string | null;
  waitMinutes?: number;
  deliveryFee: string | null;
  customerTotal: string | null;
};

type ShareJob = {
  input: InvoiceShareInput;
  resolve: (note: string) => void;
  reject: (error: Error) => void;
};

type ShareRunner = (input: InvoiceShareInput) => Promise<string>;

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

function money(value: string | null | undefined): string {
  if (!value || value.trim().length === 0) {
    return "—";
  }
  return `${value} ل.س`;
}

/** WhatsApp text invoice. Bold is *asterisks*. No staff names. */
export function invoiceMessage(input: InvoiceShareInput): string {
  const name = input.customerName?.trim();
  const lines = [
    "*DELIVERY BRO*",
    "🧾 فاتورة طلب توصيل",
    "",
    name ? `👋 مرحباً ${name}` : "👋 مرحباً",
    `📦 رقم الطلب: ${input.code}`,
    "",
    "🛒 *البنود*",
  ];
  if (input.items.length === 0) {
    lines.push("لا توجد بنود");
  } else {
    input.items.forEach((item, index) => {
      const description = item.description.trim() || "بند";
      lines.push(`${index + 1}. ${description}  ·  ${money(item.lineAmount)}`);
    });
  }
  lines.push(
    "",
    `🛍️ مجموع المشتريات: ${money(input.purchasesTotal)}`,
    ...((input.waitMinutes && input.waitMinutes > 0) ||
    (input.waitFee && input.waitFee !== "0")
      ? [
          `⏱️ انتظار${
            input.waitMinutes && input.waitMinutes > 0
              ? ` ${input.waitMinutes} د`
              : ""
          }: ${money(input.waitFee && input.waitFee !== "0" ? input.waitFee : "0")}`,
        ]
      : []),
    `🛵 أجرة التوصيل: ${money(input.deliveryFee)}`,
    `💰 *الإجمالي: ${money(input.customerTotal)}*`,
    "",
    "🙏 شكراً لثقتكم بنا",
    "نتمنى لكم يوماً سعيداً",
  );
  return lines.join("\n");
}

function targetLabel(target: WhatsAppTarget): string {
  return target === "business" ? "واتساب الأعمال" : "واتساب";
}

async function openInvoiceText(
  phone: string,
  message: string,
  target: WhatsAppTarget | null,
): Promise<void> {
  if (target) {
    try {
      await shareWhatsAppText(phone, message, target);
      return;
    } catch {
      // The native share module may be unavailable; open the chat link.
    }
  }
  const encoded = encodeURIComponent(message);
  const appUrl =
    target === "business"
      ? `https://api.whatsapp.com/send?phone=${phone}&text=${encoded}`
      : `whatsapp://send?phone=${phone}&text=${encoded}`;
  const webUrl = `https://wa.me/${phone}?text=${encoded}`;
  try {
    await Linking.openURL(appUrl);
  } catch {
    await Linking.openURL(webUrl);
  }
}

function asFileUri(uri: string): string {
  if (uri.startsWith("file://") || uri.startsWith("content://")) {
    return uri;
  }
  return `file://${uri}`;
}

async function shareCapturedImage(
  uri: string,
  input: InvoiceShareInput,
  target: WhatsAppTarget | null,
): Promise<string> {
  const phone = whatsappPhone(input.customerPhone);
  if (!phone) {
    throw new Error("رقم هاتف الزبون غير صالح لواتساب");
  }
  const appName = target ? targetLabel(target) : "واتساب";

  const safeCode = input.code.replace(/[^A-Za-z0-9_-]/g, "") || "order";
  const filename = `invoice-${safeCode}.png`;
  let fileUri = asFileUri(uri);
  if (FileSystem.cacheDirectory) {
    const copied = `${FileSystem.cacheDirectory}${filename}`;
    await FileSystem.copyAsync({ from: fileUri, to: copied });
    const info = await FileSystem.getInfoAsync(copied);
    if (!info.exists || info.size === 0) {
      throw new Error("تعذر إنشاء صورة الفاتورة");
    }
    fileUri = copied;
  }

  if (target) {
    try {
      await shareWhatsAppImage(fileUri, phone, target);
      return `تم فتح محادثة الزبون في ${appName} مع صورة الفاتورة`;
    } catch {
      // The image share is unavailable in this build; send the text invoice.
    }
  }
  try {
    await openInvoiceText(phone, invoiceMessage(input), target);
  } catch {
    throw new Error(`تعذر فتح ${appName} لإرسال الفاتورة`);
  }
  return target
    ? `تعذر إرفاق الصورة، ففُتحت المحادثة بنص الفاتورة في ${appName}`
    : "فُتحت المحادثة بنص الفاتورة عبر واتساب المتوفر";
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
type TargetChoice = {
  resolve: (target: WhatsAppTarget) => void;
  reject: (error: Error) => void;
};

export function InvoiceShareHost(): ReactElement {
  const theme = useTheme();
  const styles = useStyles();
  const [job, setJob] = useState<ShareJob | null>(null);
  const [ready, setReady] = useState(false);
  const [choice, setChoice] = useState<TargetChoice | null>(null);
  const cardRef = useRef<View>(null);
  const choiceRef = useRef<
    ((targets: WhatsAppTarget[]) => Promise<WhatsAppTarget>) | null
  >(null);

  choiceRef.current = (targets) => {
    const only = targets[0];
    if (targets.length === 1 && only) {
      return Promise.resolve(only);
    }
    return new Promise((resolve, reject) => {
      setChoice({ resolve, reject });
    });
  };

  function finishChoice(target: WhatsAppTarget) {
    choice?.resolve(target);
    setChoice(null);
  }

  function cancelChoice() {
    choice?.reject(new Error("أُلغي إرسال الفاتورة"));
    setChoice(null);
  }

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
          const targets = listWhatsAppTargets();
          let target: WhatsAppTarget | null = null;
          if (targets && targets.length === 0) {
            throw new Error(
              "لا يوجد واتساب أو واتساب أعمال على هذا الجهاز",
            );
          }
          if (targets && targets.length > 0) {
            target = (await choiceRef.current?.(targets)) ?? null;
            if (cancelled || !target) {
              return;
            }
          }
          if (cancelled) {
            return;
          }
          const note = await shareCapturedImage(uri, job.input, target);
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
        {choice ? (
          <View style={styles.choiceCard}>
            <Text style={styles.choiceTitle}>إرسال الفاتورة عبر</Text>
            <Pressable
              style={styles.choiceButton}
              onPress={() => finishChoice("personal")}
              accessibilityRole="button"
            >
              <Text style={styles.choiceButtonText}>واتساب</Text>
            </Pressable>
            <Pressable
              style={styles.choiceButton}
              onPress={() => finishChoice("business")}
              accessibilityRole="button"
            >
              <Text style={styles.choiceButtonText}>واتساب الأعمال</Text>
            </Pressable>
            <Pressable
              onPress={cancelChoice}
              accessibilityRole="button"
            >
              <Text style={styles.choiceCancel}>إلغاء</Text>
            </Pressable>
          </View>
        ) : (
          <View style={styles.busy}>
            <ActivityIndicator color={theme.onPrimary} size="large" />
            <Text style={styles.overlayText}>جاري تجهيز الفاتورة…</Text>
          </View>
        )}
      </View>
    </Modal>
  );
}

const useStyles = createStyles((theme) => ({
  overlay: {
    flex: 1,
    backgroundColor: theme.scrim,
    alignItems: "center",
    justifyContent: "center",
    padding: 24,
  },
  capture: {
    position: "absolute",
    top: 24,
    alignSelf: "center",
    backgroundColor: theme.invoicePaper,
  },
  busy: {
    zIndex: 2,
    alignItems: "center",
    gap: 12,
    padding: 16,
    borderRadius: 16,
    backgroundColor: theme.scrim,
  },
  overlayText: {
    color: theme.onPrimary,
    fontSize: 15,
    fontWeight: "700",
  },
  choiceCard: {
    zIndex: 2,
    width: "100%",
    maxWidth: 360,
    gap: 10,
    padding: 18,
    borderRadius: 18,
    backgroundColor: theme.surface,
  },
  choiceTitle: {
    color: theme.text,
    fontSize: 18,
    fontWeight: "800",
    textAlign: "center",
    marginBottom: 4,
  },
  choiceButton: {
    minHeight: 48,
    borderRadius: 12,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: theme.primaryButton,
  },
  choiceButtonText: {
    color: theme.onPrimary,
    fontSize: 16,
    fontWeight: "700",
  },
  choiceCancel: {
    color: theme.muted,
    fontSize: 15,
    fontWeight: "700",
    textAlign: "center",
    paddingVertical: 8,
  },
}));
