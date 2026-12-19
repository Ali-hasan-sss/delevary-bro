import {
  STORE_KINDS,
  STORE_KIND_LABELS,
  isStoreKind,
  type PageMeta,
  type StoreKind,
  type StoreView,
} from "@delivery/shared";
import { Ionicons } from "@expo/vector-icons";
import { useCallback, useEffect, useState } from "react";
import {
  Modal,
  Pressable,
  ScrollView,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { apiFetch } from "./api";
import { ButtonSpinner, ScreenPlaceholder } from "./loading";
import { RtlHost } from "./rtl";
import type { Session } from "./session";
import { createStyles, useTheme } from "./theme";
import { Text, TextInput } from "./typography";

const useStyles = createStyles((theme) => ({
  page: {
    flex: 1,
    backgroundColor: theme.background,
  },
  content: {
    padding: 16,
    gap: 12,
    paddingBottom: 32,
  },
  title: {
    color: theme.text,
    fontSize: 22,
    fontWeight: "700",
    textAlign: "right",
  },
  lede: {
    color: theme.muted,
    fontSize: 14,
    textAlign: "right",
  },
  input: {
    minHeight: 48,
    borderWidth: 1,
    borderColor: theme.border,
    borderRadius: 12,
    paddingHorizontal: 12,
    backgroundColor: theme.surface,
    color: theme.text,
    textAlign: "right",
  },
  select: {
    minHeight: 48,
    borderWidth: 1,
    borderColor: theme.border,
    borderRadius: 12,
    paddingHorizontal: 12,
    backgroundColor: theme.surface,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8,
  },
  selectText: {
    color: theme.text,
    fontSize: 15,
    flex: 1,
    textAlign: "right",
  },
  addButton: {
    minHeight: 48,
    borderRadius: 12,
    backgroundColor: theme.primaryButton,
    alignItems: "center",
    justifyContent: "center",
  },
  addText: {
    color: theme.onPrimary,
    fontWeight: "700",
    fontSize: 16,
  },
  card: {
    borderWidth: 1,
    borderColor: theme.border,
    borderRadius: 14,
    backgroundColor: theme.surface,
    padding: 14,
    gap: 4,
  },
  cardTitle: {
    color: theme.text,
    fontSize: 16,
    fontWeight: "700",
    textAlign: "right",
  },
  cardMeta: {
    color: theme.muted,
    fontSize: 14,
    textAlign: "right",
  },
  phone: {
    color: theme.text,
    fontSize: 14,
    textAlign: "left",
    writingDirection: "ltr",
  },
  actions: {
    flexDirection: "row",
    gap: 8,
    marginTop: 8,
  },
  quiet: {
    minHeight: 44,
    paddingHorizontal: 14,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: theme.border,
    alignItems: "center",
    justifyContent: "center",
  },
  quietText: {
    color: theme.text,
    fontWeight: "700",
  },
  dangerText: {
    color: theme.dangerFg,
    fontWeight: "700",
  },
  pager: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    gap: 8,
  },
  pagerText: {
    color: theme.muted,
    fontSize: 13,
  },
  error: {
    color: theme.dangerFg,
    textAlign: "right",
  },
  empty: {
    color: theme.muted,
    textAlign: "right",
  },
  modalScreen: {
    flex: 1,
    backgroundColor: theme.background,
  },
  modalHeader: {
    minHeight: 56,
    paddingHorizontal: 16,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    borderBottomWidth: 1,
    borderBottomColor: theme.border,
  },
  modalTitle: {
    color: theme.text,
    fontSize: 18,
    fontWeight: "700",
  },
  kindRow: {
    minHeight: 48,
    paddingHorizontal: 16,
    justifyContent: "center",
    borderBottomWidth: 1,
    borderBottomColor: theme.border,
  },
  kindRowOn: {
    backgroundColor: theme.primaryWash,
  },
  label: {
    color: theme.text,
    fontWeight: "700",
    textAlign: "right",
  },
  scrim: {
    flex: 1,
    backgroundColor: theme.scrim,
    alignItems: "center",
    justifyContent: "center",
    padding: 24,
  },
  confirm: {
    width: "100%",
    borderRadius: 16,
    backgroundColor: theme.surface,
    padding: 16,
    gap: 12,
  },
  confirmTitle: {
    color: theme.text,
    fontSize: 18,
    fontWeight: "700",
    textAlign: "right",
  },
  confirmActions: {
    flexDirection: "row",
    gap: 8,
  },
  dangerButton: {
    flex: 1,
    minHeight: 44,
    borderRadius: 12,
    backgroundColor: theme.dangerStrong,
    alignItems: "center",
    justifyContent: "center",
  },
  dangerButtonText: {
    color: theme.onPrimary,
    fontWeight: "700",
  },
}));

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

function isStoresBody(
  body: unknown,
): body is { stores: StoreView[]; page: PageMeta } {
  return (
    !!body &&
    typeof body === "object" &&
    "stores" in body &&
    Array.isArray(body.stores) &&
    "page" in body &&
    !!body.page &&
    typeof body.page === "object"
  );
}

export function StoresPage({
  session,
  onSession,
  registerBackHandler,
}: {
  session: Session;
  onSession: (session: Session) => void;
  registerBackHandler: (handler: (() => boolean) | null) => void;
}) {
  const theme = useTheme();
  const styles = useStyles();
  const insets = useSafeAreaInsets();
  const canManage = session.user.permissions.includes("stores.manage");
  const [q, setQ] = useState("");
  const [kind, setKind] = useState<StoreKind | "">("");
  const [pageNumber, setPageNumber] = useState(1);
  const [items, setItems] = useState<StoreView[]>([]);
  const [page, setPage] = useState<PageMeta | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [editing, setEditing] = useState<StoreView | "new" | null>(null);
  const [deleting, setDeleting] = useState<StoreView | null>(null);
  const [picking, setPicking] = useState<"filter" | "form" | null>(null);
  const [name, setName] = useState("");
  const [formKind, setFormKind] = useState<StoreKind>("SUPERMARKET");
  const [addressLine, setAddressLine] = useState("");
  const [phone, setPhone] = useState("");
  const [pending, setPending] = useState(false);
  const [formError, setFormError] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    const params = new URLSearchParams({
      page: String(pageNumber),
      pageSize: "20",
    });
    if (q.trim()) {
      params.set("q", q.trim());
    }
    if (kind) {
      params.set("kind", kind);
    }
    const response = await apiFetch(
      session,
      `/stores?${params.toString()}`,
      { method: "GET" },
      onSession,
    );
    const body: unknown = response ? await response.json().catch(() => null) : null;
    setLoading(false);
    if (!response?.ok || !isStoresBody(body)) {
      setError(messageOf(body, "تعذر تحميل المحلات والمتاجر"));
      return;
    }
    setItems(body.stores);
    setPage(body.page);
  }, [session, onSession, pageNumber, q, kind]);

  useEffect(() => {
    const timer = setTimeout(() => {
      void load();
    }, 250);
    return () => clearTimeout(timer);
  }, [load]);

  useEffect(() => {
    registerBackHandler(() => {
      if (picking !== null) {
        setPicking(null);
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
      return false;
    });
    return () => registerBackHandler(null);
  }, [registerBackHandler, picking, editing, deleting]);

  function openNew() {
    setEditing("new");
    setName("");
    setFormKind("SUPERMARKET");
    setAddressLine("");
    setPhone("");
    setFormError("");
  }

  function openEdit(row: StoreView) {
    setEditing(row);
    setName(row.name);
    setFormKind(row.kind);
    setAddressLine(row.addressLine);
    setPhone(row.phone ?? "");
    setFormError("");
  }

  async function save() {
    if (!editing) {
      return;
    }
    setPending(true);
    setFormError("");
    const response = await apiFetch(
      session,
      editing === "new" ? "/stores" : `/stores/${editing.id}`,
      {
        method: editing === "new" ? "POST" : "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          name: name.trim(),
          kind: formKind,
          addressLine: addressLine.trim(),
          phone: phone.trim() || null,
        }),
      },
      onSession,
    );
    const body: unknown = response ? await response.json().catch(() => null) : null;
    setPending(false);
    if (!response?.ok) {
      setFormError(messageOf(body, "تعذر حفظ المتجر"));
      return;
    }
    setEditing(null);
    setPageNumber(1);
    void load();
  }

  async function remove() {
    if (!deleting) {
      return;
    }
    setPending(true);
    setFormError("");
    const response = await apiFetch(
      session,
      `/stores/${deleting.id}`,
      { method: "DELETE" },
      onSession,
    );
    setPending(false);
    if (!response?.ok) {
      const body: unknown = response
        ? await response.json().catch(() => null)
        : null;
      setFormError(messageOf(body, "تعذر حذف المتجر"));
      return;
    }
    setDeleting(null);
    void load();
  }

  return (
    <View style={styles.page}>
      <ScrollView
        contentContainerStyle={styles.content}
        keyboardShouldPersistTaps="handled"
      >
        <Text style={styles.title}>المحلات والمتاجر</Text>
        <Text style={styles.lede}>احفظ المتجر مع عنوانه ونوعه، والهاتف اختياري.</Text>
        <TextInput
          style={styles.input}
          value={q}
          onChangeText={(value) => {
            setQ(value);
            setPageNumber(1);
          }}
          placeholder="بحث بالاسم أو العنوان أو الهاتف"
        />
        <Pressable
          style={styles.select}
          onPress={() => setPicking("filter")}
          accessibilityRole="button"
          accessibilityLabel="نوع المتجر"
        >
          <Text style={styles.selectText}>
            {kind ? STORE_KIND_LABELS[kind] : "كل الأنواع"}
          </Text>
          <Ionicons name="chevron-down" size={18} color={theme.muted} />
        </Pressable>
        {canManage ? (
          <Pressable
            style={styles.addButton}
            onPress={openNew}
            accessibilityRole="button"
          >
            <Text style={styles.addText}>متجر جديد</Text>
          </Pressable>
        ) : null}
        {error ? (
          <Text style={styles.error} accessibilityRole="alert">
            {error}
          </Text>
        ) : null}
        {loading ? (
          <ScreenPlaceholder lines={4} label="جاري تحميل المحلات…" />
        ) : items.length === 0 ? (
          <Text style={styles.empty}>لا محلات بعد</Text>
        ) : (
          items.map((row) => (
            <View key={row.id} style={styles.card}>
              <Text style={styles.cardTitle}>{row.name}</Text>
              <Text style={styles.cardMeta}>{STORE_KIND_LABELS[row.kind]}</Text>
              <Text style={styles.cardMeta}>{row.addressLine}</Text>
              {row.phone ? <Text style={styles.phone}>{row.phone}</Text> : null}
              {canManage ? (
                <View style={styles.actions}>
                  <Pressable
                    style={styles.quiet}
                    onPress={() => openEdit(row)}
                    accessibilityRole="button"
                  >
                    <Text style={styles.quietText}>تعديل</Text>
                  </Pressable>
                  <Pressable
                    style={styles.quiet}
                    onPress={() => {
                      setFormError("");
                      setDeleting(row);
                    }}
                    accessibilityRole="button"
                  >
                    <Text style={styles.dangerText}>حذف</Text>
                  </Pressable>
                </View>
              ) : null}
            </View>
          ))
        )}
        {page && page.pageCount > 1 ? (
          <View style={styles.pager}>
            <Pressable
              style={styles.quiet}
              disabled={page.page <= 1}
              onPress={() => setPageNumber(page.page - 1)}
              accessibilityRole="button"
            >
              <Text style={styles.quietText}>السابق</Text>
            </Pressable>
            <Text style={styles.pagerText}>
              صفحة {page.page} من {page.pageCount}
            </Text>
            <Pressable
              style={styles.quiet}
              disabled={page.page >= page.pageCount}
              onPress={() => setPageNumber(page.page + 1)}
              accessibilityRole="button"
            >
              <Text style={styles.quietText}>التالي</Text>
            </Pressable>
          </View>
        ) : null}
      </ScrollView>

      <Modal
        visible={editing !== null}
        animationType="slide"
        onRequestClose={() => setEditing(null)}
      >
        <RtlHost style={styles.modalScreen}>
          <View
            style={[
              styles.modalHeader,
              { paddingTop: Math.max(insets.top, 8) },
            ]}
          >
            <Text style={styles.modalTitle}>
              {editing === "new" ? "متجر جديد" : "تعديل المتجر"}
            </Text>
            <Pressable
              onPress={() => setEditing(null)}
              accessibilityRole="button"
              accessibilityLabel="إغلاق"
            >
              <Ionicons name="close" size={24} color={theme.text} />
            </Pressable>
          </View>
          <ScrollView
            contentContainerStyle={styles.content}
            keyboardShouldPersistTaps="handled"
          >
            <Text style={styles.label}>الاسم</Text>
            <TextInput
              style={styles.input}
              value={name}
              onChangeText={setName}
              maxLength={160}
            />
            <Text style={styles.label}>نوع المتجر</Text>
            <Pressable
              style={styles.select}
              onPress={() => setPicking("form")}
              accessibilityRole="button"
            >
              <Text style={styles.selectText}>
                {STORE_KIND_LABELS[formKind]}
              </Text>
              <Ionicons name="chevron-down" size={18} color={theme.muted} />
            </Pressable>
            <Text style={styles.label}>العنوان</Text>
            <TextInput
              style={styles.input}
              value={addressLine}
              onChangeText={setAddressLine}
              maxLength={500}
            />
            <Text style={styles.label}>الهاتف (اختياري)</Text>
            <TextInput
              style={[styles.input, { textAlign: "left" }]}
              value={phone}
              onChangeText={setPhone}
              keyboardType="phone-pad"
              maxLength={32}
            />
            {formError ? (
              <Text style={styles.error} accessibilityRole="alert">
                {formError}
              </Text>
            ) : null}
            <Pressable
              style={styles.addButton}
              disabled={pending}
              onPress={() => void save()}
              accessibilityRole="button"
            >
              {pending ? (
                <ButtonSpinner light />
              ) : (
                <Text style={styles.addText}>حفظ</Text>
              )}
            </Pressable>
          </ScrollView>
        </RtlHost>
      </Modal>

      <Modal
        visible={picking !== null}
        animationType="slide"
        onRequestClose={() => setPicking(null)}
      >
        <RtlHost style={styles.modalScreen}>
          <View
            style={[
              styles.modalHeader,
              { paddingTop: Math.max(insets.top, 8) },
            ]}
          >
            <Text style={styles.modalTitle}>نوع المتجر</Text>
            <Pressable
              onPress={() => setPicking(null)}
              accessibilityRole="button"
              accessibilityLabel="إغلاق"
            >
              <Ionicons name="close" size={24} color={theme.text} />
            </Pressable>
          </View>
          <ScrollView>
            {picking === "filter" ? (
              <Pressable
                style={[styles.kindRow, kind === "" ? styles.kindRowOn : null]}
                onPress={() => {
                  setKind("");
                  setPageNumber(1);
                  setPicking(null);
                }}
                accessibilityRole="button"
              >
                <Text style={styles.selectText}>كل الأنواع</Text>
              </Pressable>
            ) : null}
            {STORE_KINDS.map((item) => {
              const selected =
                picking === "filter" ? kind === item : formKind === item;
              return (
                <Pressable
                  key={item}
                  style={[styles.kindRow, selected ? styles.kindRowOn : null]}
                  onPress={() => {
                    if (picking === "filter") {
                      setKind(item);
                      setPageNumber(1);
                    } else if (isStoreKind(item)) {
                      setFormKind(item);
                    }
                    setPicking(null);
                  }}
                  accessibilityRole="button"
                >
                  <Text style={styles.selectText}>
                    {STORE_KIND_LABELS[item]}
                  </Text>
                </Pressable>
              );
            })}
          </ScrollView>
        </RtlHost>
      </Modal>

      <Modal
        visible={deleting !== null}
        transparent
        animationType="fade"
        onRequestClose={() => setDeleting(null)}
      >
        <RtlHost style={styles.scrim}>
          <View style={styles.confirm}>
            <Text style={styles.confirmTitle}>حذف المتجر؟</Text>
            <Text style={styles.lede}>{deleting?.name ?? ""}</Text>
            {formError ? (
              <Text style={styles.error} accessibilityRole="alert">
                {formError}
              </Text>
            ) : null}
            <View style={styles.confirmActions}>
              <Pressable
                style={styles.dangerButton}
                disabled={pending}
                onPress={() => void remove()}
                accessibilityRole="button"
              >
                {pending ? (
                  <ButtonSpinner light />
                ) : (
                  <Text style={styles.dangerButtonText}>حذف</Text>
                )}
              </Pressable>
              <Pressable
                style={[styles.quiet, { flex: 1 }]}
                onPress={() => setDeleting(null)}
                accessibilityRole="button"
              >
                <Text style={styles.quietText}>إلغاء</Text>
              </Pressable>
            </View>
          </View>
        </RtlHost>
      </Modal>
    </View>
  );
}
