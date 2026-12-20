import { Image, StyleSheet, View } from "react-native";
import logo from "./assets/logo.jpeg";
import type { InvoiceShareInput } from "./invoice-share";
import { Text } from "./typography";

const COLORS = {
  primary: "#c2410c",
  secondary: "#d71920",
  accent: "#ffc928",
  ink: "#171717",
  muted: "#64748b",
  line: "#fed7aa",
  soft: "#fff7ed",
  softAmber: "#fffbeb",
  white: "#ffffff",
};

function formatAmount(value: string | null | undefined): string {
  if (!value || value.trim().length === 0) {
    return "—";
  }
  return `${value} ل.س`;
}

export function InvoiceCard({ input }: { input: InvoiceShareInput }) {
  const name = input.customerName?.trim() || "الزبون";

  return (
    <View style={styles.page} collapsable={false}>
      <View style={styles.card} collapsable={false}>
        <View style={styles.header}>
          <View style={styles.brandRow}>
            <View style={styles.logoBox}>
              <Image source={logo} style={styles.logo} />
            </View>
            <View style={styles.brandText}>
              <Text style={styles.brand}>DELIVERY BRO</Text>
              <Text style={styles.brandSub}>فاتورة طلب توصيل</Text>
            </View>
          </View>
          <View style={styles.codeBlock}>
            <Text style={styles.codeLabel}>رقم الطلب</Text>
            <Text style={styles.codeValue}>{input.code}</Text>
          </View>
        </View>

        <View style={styles.metaRow}>
          <View style={styles.metaBlock}>
            <Text style={styles.metaLabel}>الزبون</Text>
            <Text style={styles.metaValue}>{name}</Text>
          </View>
          <View style={[styles.metaBlock, styles.metaLeft]}>
            <Text style={styles.metaLabel}>الهاتف</Text>
            <Text style={[styles.metaValue, styles.ltr]}>{input.customerPhone}</Text>
          </View>
        </View>

        <View style={styles.table}>
          <View style={styles.tableHead}>
            <Text style={[styles.th, styles.thHash]}>#</Text>
            <Text style={[styles.th, styles.thDesc]}>البيان</Text>
            <Text style={[styles.th, styles.thAmount]}>المبلغ</Text>
          </View>
          {input.items.length === 0 ? (
            <Text style={styles.empty}>لا توجد بنود</Text>
          ) : (
            input.items.map((item, index) => (
              <View
                key={`${item.description}-${index}`}
                style={[styles.tr, index % 2 === 1 ? styles.trAlt : null]}
              >
                <Text style={[styles.td, styles.tdHash]}>{index + 1}</Text>
                <Text style={[styles.td, styles.tdDesc]}>{item.description}</Text>
                <Text style={[styles.td, styles.tdAmount]}>
                  {formatAmount(item.lineAmount)}
                </Text>
              </View>
            ))
          )}
        </View>

        <View style={styles.summary}>
          <View style={[styles.summaryRow, styles.summarySoft]}>
            <Text style={styles.summaryLabel}>مجموع المشتريات</Text>
            <Text style={styles.summaryValue}>
              {formatAmount(input.purchasesTotal)}
            </Text>
          </View>
          {(input.waitMinutes && input.waitMinutes > 0) ||
          (input.waitFee && input.waitFee !== "0") ? (
            <View style={styles.summaryRow}>
              <Text style={styles.summaryLabel}>
                انتظار
                {input.waitMinutes && input.waitMinutes > 0
                  ? ` (${input.waitMinutes} د)`
                  : ""}
              </Text>
              <Text style={styles.summaryValue}>
                {formatAmount(input.waitFee)}
              </Text>
            </View>
          ) : null}
          <View style={styles.summaryRow}>
            <Text style={styles.summaryLabel}>أجرة التوصيل</Text>
            <Text style={styles.summaryValue}>
              {formatAmount(input.deliveryFee)}
            </Text>
          </View>
          <View style={[styles.summaryRow, styles.summaryTotal]}>
            <Text style={styles.summaryTotalLabel}>الإجمالي</Text>
            <Text style={styles.summaryTotalValue}>
              {formatAmount(input.customerTotal)}
            </Text>
          </View>
        </View>

        <View style={styles.footer}>
          <Text style={styles.thanks}>شكراً لثقتكم بنا</Text>
          <Text style={styles.footerSub}>
            DELIVERY BRO · نتمنى لكم يوماً سعيداً
          </Text>
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  page: {
    width: 360,
    padding: 14,
    backgroundColor: COLORS.soft,
    direction: "rtl",
  },
  card: {
    borderRadius: 18,
    borderWidth: 1,
    borderColor: COLORS.line,
    overflow: "hidden",
    backgroundColor: COLORS.white,
    direction: "rtl",
  },
  header: {
    minHeight: 88,
    paddingHorizontal: 14,
    paddingVertical: 14,
    backgroundColor: COLORS.primary,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 10,
  },
  brandRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    flexShrink: 1,
  },
  logoBox: {
    width: 56,
    height: 40,
    borderRadius: 8,
    backgroundColor: COLORS.white,
    alignItems: "center",
    justifyContent: "center",
    padding: 3,
  },
  logo: { width: 50, height: 34, resizeMode: "contain" },
  brandText: { alignItems: "flex-end", gap: 2 },
  brand: {
    color: COLORS.white,
    fontSize: 16,
    fontWeight: "800",
    letterSpacing: 0.5,
  },
  brandSub: { color: "#FFEDD5", fontSize: 11 },
  codeBlock: { alignItems: "flex-start" },
  codeLabel: { color: "#FFEDD5", fontSize: 11 },
  codeValue: {
    marginTop: 2,
    color: COLORS.white,
    fontSize: 16,
    fontWeight: "800",
    writingDirection: "ltr",
  },
  metaRow: {
    paddingHorizontal: 14,
    paddingTop: 12,
    paddingBottom: 8,
    flexDirection: "row",
    justifyContent: "space-between",
    gap: 12,
  },
  metaBlock: { flexShrink: 1 },
  metaLeft: { alignItems: "flex-start" },
  metaLabel: { color: COLORS.muted, fontSize: 11, textAlign: "right" },
  metaValue: {
    marginTop: 2,
    color: COLORS.ink,
    fontSize: 14,
    fontWeight: "700",
    textAlign: "right",
  },
  ltr: { writingDirection: "ltr", textAlign: "left" },
  table: {
    marginHorizontal: 14,
    marginBottom: 12,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: "#fde68a",
    overflow: "hidden",
    backgroundColor: COLORS.softAmber,
  },
  tableHead: {
    flexDirection: "row",
    backgroundColor: COLORS.accent,
    paddingVertical: 8,
    paddingHorizontal: 8,
  },
  th: { color: COLORS.ink, fontSize: 12, fontWeight: "700" },
  thHash: { width: 28, textAlign: "center" },
  thDesc: { flex: 1, textAlign: "right", paddingHorizontal: 6 },
  thAmount: { width: 88, textAlign: "left" },
  tr: {
    flexDirection: "row",
    alignItems: "center",
    paddingVertical: 9,
    paddingHorizontal: 8,
    borderTopWidth: 1,
    borderTopColor: "#f1f5f9",
  },
  trAlt: { backgroundColor: "rgba(255,255,255,0.55)" },
  td: { color: COLORS.ink, fontSize: 12 },
  tdHash: { width: 28, textAlign: "center", color: COLORS.muted },
  tdDesc: { flex: 1, textAlign: "right", paddingHorizontal: 6 },
  tdAmount: {
    width: 88,
    textAlign: "left",
    fontWeight: "700",
    writingDirection: "ltr",
  },
  empty: {
    padding: 14,
    textAlign: "center",
    color: COLORS.muted,
  },
  summary: {
    marginHorizontal: 14,
    marginBottom: 12,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: COLORS.line,
    overflow: "hidden",
  },
  summaryRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    paddingHorizontal: 12,
    paddingVertical: 11,
    backgroundColor: COLORS.white,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.line,
  },
  summarySoft: { backgroundColor: COLORS.soft },
  summaryLabel: { color: COLORS.ink, fontSize: 13, fontWeight: "700" },
  summaryValue: {
    color: COLORS.ink,
    fontSize: 13,
    fontWeight: "700",
    writingDirection: "ltr",
  },
  summaryTotal: {
    backgroundColor: COLORS.primary,
    borderBottomWidth: 0,
    paddingVertical: 13,
  },
  summaryTotalLabel: {
    color: COLORS.white,
    fontSize: 14,
    fontWeight: "800",
  },
  summaryTotalValue: {
    color: COLORS.white,
    fontSize: 15,
    fontWeight: "800",
    writingDirection: "ltr",
  },
  footer: {
    paddingVertical: 16,
    paddingHorizontal: 14,
    backgroundColor: COLORS.soft,
    borderTopWidth: 1,
    borderTopColor: COLORS.line,
    alignItems: "center",
    gap: 4,
  },
  thanks: {
    color: COLORS.primary,
    fontSize: 14,
    fontWeight: "700",
  },
  footerSub: {
    color: COLORS.muted,
    fontSize: 11,
  },
});
