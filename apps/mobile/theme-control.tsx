import { Pressable, StyleSheet, View } from "react-native";
import {
  useTheme,
  useThemePreference,
  type ThemePreference,
} from "./theme";
import { Text } from "./typography";

const CHOICES: { id: ThemePreference; label: string }[] = [
  { id: "light", label: "فاتح" },
  { id: "dark", label: "داكن" },
  { id: "system", label: "تلقائي" },
];

export function ThemePreferenceControl() {
  const theme = useTheme();
  const { preference, setPreference } = useThemePreference();
  return (
    <View
      style={[
        styles.card,
        { backgroundColor: theme.surfaceMuted, borderColor: theme.border },
      ]}
    >
      <Text style={[styles.title, { color: theme.text }]}>المظهر</Text>
      <View style={styles.row}>
        {CHOICES.map((choice) => {
          const selected = preference === choice.id;
          return (
            <Pressable
              key={choice.id}
              style={[
                styles.choice,
                {
                  backgroundColor: selected ? theme.primaryButton : theme.surface,
                  borderColor: selected ? theme.primaryButton : theme.border,
                },
              ]}
              onPress={() => setPreference(choice.id)}
              accessibilityRole="button"
              accessibilityState={{ selected }}
              accessibilityLabel={`المظهر ${choice.label}`}
            >
              <Text
                style={[
                  styles.choiceText,
                  { color: selected ? theme.onPrimary : theme.text },
                ]}
              >
                {choice.label}
              </Text>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    borderWidth: 1,
    borderRadius: 16,
    padding: 12,
    gap: 10,
  },
  title: {
    fontSize: 15,
    fontWeight: "700",
    writingDirection: "rtl",
    textAlign: "right",
  },
  row: {
    flexDirection: "row",
    gap: 8,
  },
  choice: {
    flex: 1,
    minHeight: 48,
    borderRadius: 12,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 8,
  },
  choiceText: {
    fontSize: 14,
    fontWeight: "700",
    textAlign: "center",
  },
});
