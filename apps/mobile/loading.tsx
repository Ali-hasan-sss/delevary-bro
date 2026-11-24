import { ActivityIndicator, StyleSheet, View } from "react-native";
import { theme } from "./theme";
import { Text } from "./typography";

export function ScreenPlaceholder({
  lines = 4,
  label = "جاري التحميل…",
}: {
  lines?: number;
  label?: string;
}) {
  return (
    <View style={styles.wrap} accessibilityRole="progressbar" accessibilityLabel={label}>
      <ActivityIndicator color={theme.primary} size="large" />
      <Text style={styles.label}>{label}</Text>
      <View style={styles.blocks}>
        {Array.from({ length: lines }, (_, index) => (
          <View
            key={index}
            style={[
              styles.block,
              index === 0 ? styles.blockWide : null,
              index === lines - 1 ? styles.blockShort : null,
            ]}
          />
        ))}
      </View>
    </View>
  );
}

export function ButtonSpinner({ light = false }: { light?: boolean }) {
  return (
    <ActivityIndicator
      color={light ? theme.onPrimary : theme.primary}
      size="small"
    />
  );
}

const styles = StyleSheet.create({
  wrap: {
    alignSelf: "stretch",
    alignItems: "center",
    gap: 14,
    paddingVertical: 28,
  },
  label: {
    color: theme.muted,
    fontSize: 14,
    fontWeight: "600",
    writingDirection: "rtl",
    textAlign: "center",
  },
  blocks: {
    alignSelf: "stretch",
    gap: 10,
    marginTop: 8,
  },
  block: {
    height: 56,
    borderRadius: 14,
    backgroundColor: "#E2E8F0",
    opacity: 0.7,
  },
  blockWide: { height: 88 },
  blockShort: { width: "62%", alignSelf: "flex-end" },
});
