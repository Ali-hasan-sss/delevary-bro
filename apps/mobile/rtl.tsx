import type { ReactNode } from "react";
import {
  I18nManager,
  StyleSheet,
  View,
  type TextStyle,
  type ViewProps,
} from "react-native";

/** App is Arabic-only: layout must always be RTL. */
export const APP_IS_RTL = true;

export function ensureAppRtl(): void {
  I18nManager.allowRTL(true);
  I18nManager.forceRTL(true);
  I18nManager.swapLeftAndRightInRTL(false);
}

ensureAppRtl();

/** Logical start/end are valid at runtime on RN but missing from older TextStyle typings. */
export type AppTextAlign = NonNullable<TextStyle["textAlign"]> | "start" | "end";

/**
 * Map author-intended alignment to values that survive RN's RTL left/right swap.
 * Prefer logical start/end — they are not mirrored by doLeftAndRightSwapInRTL.
 * - Arabic default / "right" → "start" (right edge when isRTL)
 * - Phone/number "left" → "end" (left edge when isRTL)
 */
export function resolveTextAlign(
  align: TextStyle["textAlign"] | undefined,
): AppTextAlign {
  if (align === "center" || align === "justify") {
    return align;
  }
  if (align === "left") {
    return I18nManager.isRTL ? "end" : "left";
  }
  // right, auto, or unset → Arabic end side
  return I18nManager.isRTL ? "start" : "right";
}

type RtlHostProps = ViewProps & {
  children: ReactNode;
  physical?: boolean;
};

export function RtlHost({
  children,
  style,
  physical = false,
  ...rest
}: RtlHostProps) {
  return (
    <View {...rest} style={[physical ? styles.ltr : styles.rtl, style]}>
      {children}
    </View>
  );
}

const styles = StyleSheet.create({
  rtl: { direction: "rtl" },
  ltr: { direction: "ltr" },
});
