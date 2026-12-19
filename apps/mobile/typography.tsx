import {
  Cairo_400Regular,
  Cairo_500Medium,
  Cairo_600SemiBold,
  Cairo_700Bold,
  Cairo_800ExtraBold,
  useFonts,
} from "@expo-google-fonts/cairo";
import { forwardRef, type ComponentProps, type ReactElement, type Ref } from "react";
import {
  Platform,
  StyleSheet,
  Text as RNText,
  TextInput as RNTextInput,
  type StyleProp,
  type TextProps,
  type TextStyle,
  type TextInputProps,
} from "react-native";
import { resolveTextAlign } from "./rtl";
import { useTheme } from "./theme";

export const cairoFonts = {
  Cairo_400Regular,
  Cairo_500Medium,
  Cairo_600SemiBold,
  Cairo_700Bold,
  Cairo_800ExtraBold,
};

export function useAppFonts() {
  return useFonts(cairoFonts);
}

function familyForWeight(weight: TextStyle["fontWeight"]): string {
  const value =
    weight === "bold"
      ? "700"
      : weight === "normal" || weight == null
        ? "400"
        : String(weight);
  if (value === "800" || value === "900") {
    return "Cairo_800ExtraBold";
  }
  if (value === "700") {
    return "Cairo_700Bold";
  }
  if (value === "600") {
    return "Cairo_600SemiBold";
  }
  if (value === "500") {
    return "Cairo_500Medium";
  }
  return "Cairo_400Regular";
}

function typographyStyle(
  style: StyleProp<TextStyle> | undefined,
  options?: { input?: boolean },
): StyleProp<TextStyle> {
  const flat = StyleSheet.flatten(style) ?? {};
  const fontFamily = familyForWeight(flat.fontWeight);
  const textAlign = resolveTextAlign(flat.textAlign);
  // Labels: strip Android font padding. Inputs handle padding themselves.
  const androidPad =
    Platform.OS === "android" && !options?.input
      ? { includeFontPadding: false }
      : null;
  return [
    {
      fontFamily,
      writingDirection: flat.writingDirection ?? "rtl",
      textAlign: textAlign as TextStyle["textAlign"],
      ...androidPad,
    },
    style,
    {
      fontFamily,
      fontWeight: undefined,
      textAlign: textAlign as TextStyle["textAlign"],
      writingDirection: flat.writingDirection ?? "rtl",
      ...androidPad,
    },
  ];
}

/** Drop vertical metrics that pull Cairo glyphs to the top of inputs. */
function withoutVerticalMetrics(style: TextStyle): TextStyle {
  const next: TextStyle = { ...style };
  delete next.lineHeight;
  delete next.paddingTop;
  delete next.paddingBottom;
  delete next.paddingVertical;
  delete next.height;
  return next;
}

export const Text = forwardRef(function Text(
  props: TextProps,
  ref: Ref<RNText>,
): ReactElement {
  const theme = useTheme();
  return (
    <RNText
      ref={ref as never}
      {...props}
      style={[{ color: theme.text }, typographyStyle(props.style)]}
    />
  );
});

export const TextInput = forwardRef(function TextInput(
  props: TextInputProps,
  ref: Ref<RNTextInput>,
): ReactElement {
  const theme = useTheme();
  const {
    textAlign: textAlignProp,
    style,
    textAlignVertical,
    placeholderTextColor,
    keyboardAppearance,
    ...rest
  } = props;
  const flat = StyleSheet.flatten(style) ?? {};
  const multiline = Boolean(props.multiline);
  const requestedHeight =
    typeof flat.height === "number"
      ? flat.height
      : typeof flat.minHeight === "number"
        ? flat.minHeight
        : 48;
  const boxHeight = Math.max(requestedHeight, multiline ? 0 : 52);

  return (
    <RNTextInput
      ref={ref as never}
      {...rest}
      multiline={props.multiline}
      textAlignVertical={
        textAlignVertical ?? (multiline ? "top" : "center")
      }
      keyboardAppearance={
        keyboardAppearance ?? (theme.mode === "dark" ? "dark" : "light")
      }
      style={typographyStyle(
        [
          { color: theme.text },
          styles.inputBase,
          multiline ? styles.inputMultiline : styles.inputSingle,
          textAlignProp ? { textAlign: textAlignProp } : null,
          withoutVerticalMetrics(flat),
          style,
          multiline
            ? {
                minHeight: Math.max(
                  typeof flat.minHeight === "number" ? flat.minHeight : 110,
                  110,
                ),
                paddingTop: 14,
                paddingBottom: 14,
                textAlignVertical: "top",
                ...(Platform.OS === "android"
                  ? { includeFontPadding: true }
                  : null),
              }
            : {
                // Fixed box + zero vertical padding + center is the reliable
                // Cairo/Android combo; height absorbs font metrics.
                height: boxHeight,
                minHeight: boxHeight,
                paddingTop: 0,
                paddingBottom: 0,
                paddingVertical: 0,
                textAlignVertical: "center",
                ...(Platform.OS === "android"
                  ? { includeFontPadding: false }
                  : null),
              },
        ],
        { input: true },
      )}
      placeholderTextColor={placeholderTextColor ?? theme.muted}
    />
  );
});

const styles = StyleSheet.create({
  inputBase: {
    fontSize: 16,
    paddingHorizontal: 12,
  },
  inputSingle: {
    textAlignVertical: "center",
  },
  inputMultiline: {
    textAlignVertical: "top",
  },
});

export type AppTextProps = ComponentProps<typeof Text>;
export type AppTextInputProps = ComponentProps<typeof TextInput>;
export type TextInputRef = RNTextInput;
