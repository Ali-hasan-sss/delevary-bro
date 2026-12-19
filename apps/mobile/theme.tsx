import * as SecureStore from "expo-secure-store";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import { Appearance, StyleSheet } from "react-native";

export type ThemeMode = "light" | "dark";
export type ThemePreference = "system" | "light" | "dark";

export type Palette = {
  mode: ThemeMode;
  primary: string;
  primaryButton: string;
  primaryPressed: string;
  primaryWash: string;
  onPrimary: string;
  onPrimarySoft: string;
  onPrimaryMuted: string;
  secondary: string;
  accent: string;
  text: string;
  background: string;
  surface: string;
  surfaceMuted: string;
  border: string;
  muted: string;
  dangerBg: string;
  dangerFg: string;
  dangerBorder: string;
  dangerStrong: string;
  warmBg: string;
  warmFg: string;
  warmBorder: string;
  okBg: string;
  okFg: string;
  warningBg: string;
  warningFg: string;
  neutralBg: string;
  neutralFg: string;
  skeleton: string;
  scrim: string;
  shadow: string;
  switchOff: string;
  switchOn: string;
  switchThumb: string;
  whatsapp: string;
  logoPlate: string;
  invoicePaper: string;
  brandBg: string;
  brandLine: string;
  brandText: string;
  brandMuted: string;
  brandDanger: string;
  brandField: string;
  brandFieldText: string;
  brandFieldBorder: string;
  fontRegular: string;
  fontMedium: string;
  fontSemiBold: string;
  fontBold: string;
  fontExtraBold: string;
};

const fonts = {
  fontRegular: "Cairo_400Regular",
  fontMedium: "Cairo_500Medium",
  fontSemiBold: "Cairo_600SemiBold",
  fontBold: "Cairo_700Bold",
  fontExtraBold: "Cairo_800ExtraBold",
} as const;

const shared = {
  ...fonts,
  primaryButton: "#C2410C",
  primaryPressed: "#9A3412",
  onPrimary: "#FFFFFF",
  onPrimarySoft: "#FFEDD5",
  onPrimaryMuted: "#FED7AA",
  secondary: "#D71920",
  accent: "#FFC928",
  dangerStrong: "#DC2626",
  whatsapp: "#25D366",
  logoPlate: "#FFFFFF",
  invoicePaper: "#FFF7ED",
  brandBg: "#171717",
  brandLine: "#231C18",
  brandText: "#FFFFFF",
  brandMuted: "#D6D3D1",
  brandDanger: "#FECACA",
  brandField: "#FFFFFF",
  brandFieldText: "#171717",
  brandFieldBorder: "#D6D3D1",
  shadow: "#000000",
} as const;

export const lightPalette: Palette = {
  ...shared,
  mode: "light",
  primary: "#C2410C",
  primaryWash: "rgba(194, 65, 12, 0.14)",
  text: "#171717",
  background: "#F8FAFC",
  surface: "#FFFFFF",
  surfaceMuted: "#F1F5F9",
  border: "#E5E7EB",
  muted: "#64748B",
  dangerBg: "#FEE2E2",
  dangerFg: "#991B1B",
  dangerBorder: "#FECACA",
  warmBg: "#FFF7ED",
  warmFg: "#9A3412",
  warmBorder: "#FDBA74",
  okBg: "#ECFDF5",
  okFg: "#166534",
  warningBg: "#FEF3C7",
  warningFg: "#92400E",
  neutralBg: "#E2E8F0",
  neutralFg: "#334155",
  skeleton: "#E2E8F0",
  scrim: "rgba(15, 15, 15, 0.5)",
  switchOff: "#CBD5E1",
  switchOn: "#FDBA74",
  switchThumb: "#FFFFFF",
};

export const darkPalette: Palette = {
  ...shared,
  mode: "dark",
  primary: "#FDBA74",
  primaryWash: "rgba(253, 186, 116, 0.22)",
  text: "#FAF7F2",
  background: "#12100E",
  surface: "#1C1917",
  surfaceMuted: "#2A2623",
  border: "#8A7E74",
  muted: "#D6D3D1",
  dangerBg: "#3F1D1D",
  dangerFg: "#FECACA",
  dangerBorder: "#FCA5A5",
  warmBg: "#3F2A1D",
  warmFg: "#FFEDD5",
  warmBorder: "#FDBA74",
  okBg: "#052E16",
  okFg: "#86EFAC",
  warningBg: "#422006",
  warningFg: "#FDE68A",
  neutralBg: "#3F3A36",
  neutralFg: "#E7E5E4",
  skeleton: "#3F3A36",
  scrim: "rgba(0, 0, 0, 0.72)",
  switchOff: "#57534E",
  switchOn: "#FDBA74",
  switchThumb: "#F5F5F4",
};

const STORAGE_KEY = "theme-preference";

const PaletteContext = createContext<Palette>(lightPalette);
const PreferenceContext = createContext<{
  preference: ThemePreference;
  setPreference: (next: ThemePreference) => void;
}>({
  preference: "system",
  setPreference: () => undefined,
});

function systemMode(): ThemeMode {
  return Appearance.getColorScheme() === "dark" ? "dark" : "light";
}

export function ThemeProvider({ children }: { children: ReactNode }) {
  const [preference, setPreferenceState] = useState<ThemePreference>("system");
  const [system, setSystem] = useState<ThemeMode>(systemMode);

  useEffect(() => {
    let active = true;
    void SecureStore.getItemAsync(STORAGE_KEY)
      .then((value) => {
        if (!active) {
          return;
        }
        if (value === "light" || value === "dark" || value === "system") {
          setPreferenceState(value);
        }
      })
      .catch(() => undefined);
    const subscription = Appearance.addChangeListener(({ colorScheme }) => {
      setSystem(colorScheme === "dark" ? "dark" : "light");
    });
    return () => {
      active = false;
      subscription.remove();
    };
  }, []);

  const setPreference = useCallback((next: ThemePreference) => {
    setPreferenceState(next);
    void SecureStore.setItemAsync(STORAGE_KEY, next).catch(() => undefined);
  }, []);

  const palette =
    preference === "dark"
      ? darkPalette
      : preference === "light"
        ? lightPalette
        : system === "dark"
          ? darkPalette
          : lightPalette;

  const preferenceValue = useMemo(
    () => ({ preference, setPreference }),
    [preference, setPreference],
  );

  return (
    <PreferenceContext.Provider value={preferenceValue}>
      <PaletteContext.Provider value={palette}>{children}</PaletteContext.Provider>
    </PreferenceContext.Provider>
  );
}

export function useTheme(): Palette {
  return useContext(PaletteContext);
}

export function useThemePreference() {
  return useContext(PreferenceContext);
}

export function createStyles<T extends StyleSheet.NamedStyles<T>>(
  factory: (theme: Palette) => T,
): () => T {
  let lightStyles: T | null = null;
  let darkStyles: T | null = null;
  return function useStyles(): T {
    const theme = useTheme();
    if (theme.mode === "dark") {
      darkStyles ??= StyleSheet.create(factory(darkPalette));
      return darkStyles;
    }
    lightStyles ??= StyleSheet.create(factory(lightPalette));
    return lightStyles;
  };
}
