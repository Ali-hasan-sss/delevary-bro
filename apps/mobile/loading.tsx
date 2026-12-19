import { ActivityIndicator, View } from "react-native";
import { createStyles, useTheme } from "./theme";
import { Text } from "./typography";

export function ScreenPlaceholder({
  lines = 4,
  label = "جاري التحميل…",
}: {
  lines?: number;
  label?: string;
}) {
  const theme = useTheme();
  const styles = useStyles();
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
  const theme = useTheme();
  return (
    <ActivityIndicator
      color={light ? theme.onPrimary : theme.primary}
      size="small"
    />
  );
}

const useStyles = createStyles((theme) => ({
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
    backgroundColor: theme.skeleton,
    opacity: 0.7,
  },
  blockWide: { height: 88 },
  blockShort: { width: "62%", alignSelf: "flex-end" },
}));
