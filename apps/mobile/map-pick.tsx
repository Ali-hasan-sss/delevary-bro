import { useMemo, useState } from "react";
import { Ionicons } from "@expo/vector-icons";
import {
  Modal,
  Platform,
  Pressable,
  View,
} from "react-native";
import { WebView, type WebViewNavigation } from "react-native-webview";
import {
  formatPoint,
  parseLocationText,
  type GeoPoint,
} from "./parse-location";
import { RtlHost } from "./rtl";
import { createStyles, useTheme } from "./theme";
import { Text } from "./typography";

const BAGHDAD: GeoPoint = { latitude: 33.3152, longitude: 44.3661 };

function mapsUrl(point: GeoPoint | null): string {
  const start = point ?? BAGHDAD;
  return `https://www.google.com/maps/@${start.latitude},${start.longitude},15z?hl=ar`;
}

export function MapPickModal({
  visible,
  initial,
  onClose,
  onPick,
}: {
  visible: boolean;
  initial: GeoPoint | null;
  onClose: () => void;
  onPick: (point: GeoPoint) => void;
}) {
  const theme = useTheme();
  const styles = useStyles();
  const startUrl = useMemo(() => mapsUrl(initial), [initial]);
  const [detected, setDetected] = useState<GeoPoint | null>(initial);

  function readUrl(url: string) {
    const point = parseLocationText(url);
    if (point) {
      setDetected(point);
    }
  }

  function onNav(event: WebViewNavigation) {
    if (event.url) {
      readUrl(event.url);
    }
  }

  return (
    <Modal visible={visible} animationType="slide" onRequestClose={onClose}>
      <RtlHost style={styles.screen}>
        <View style={styles.header}>
          <Text style={styles.title}>خرائط جوجل</Text>
          <Pressable
            style={styles.closeHit}
            onPress={onClose}
            accessibilityRole="button"
            accessibilityLabel="إغلاق"
            hitSlop={8}
          >
            <Ionicons name="close" size={24} color={theme.text} />
          </Pressable>
        </View>
        <Text style={styles.hint}>
          حرّك الخريطة إلى الموقع المطلوب، ثم أكّد عندما يظهر الرابط بإحداثيات.
        </Text>
        <WebView
          style={styles.web}
          source={{ uri: startUrl }}
          onNavigationStateChange={onNav}
          onLoadEnd={(event) => {
            const url = event.nativeEvent.url;
            if (url) {
              readUrl(url);
            }
          }}
          onMessage={(event) => {
            readUrl(event.nativeEvent.data);
          }}
          injectedJavaScript={`
            (function () {
              var last = '';
              function send() {
                try {
                  var href = String(window.location.href || '');
                  if (href && href !== last) {
                    last = href;
                    window.ReactNativeWebView && window.ReactNativeWebView.postMessage(href);
                  }
                } catch (e) {}
              }
              send();
              setInterval(send, 800);
              true;
            })();
          `}
          setSupportMultipleWindows={false}
          javaScriptEnabled
          domStorageEnabled
          geolocationEnabled
          startInLoadingState
        />
        <View style={styles.footer}>
          {detected ? (
            <Text style={styles.coords}>{formatPoint(detected)}</Text>
          ) : (
            <Text style={styles.footerHint}>
              لم يُلتقط موقع بعد — افتح مكانًا أو الصق رابط واتساب لاحقًا
            </Text>
          )}
          <Pressable
            style={[styles.confirm, !detected ? styles.confirmOff : null]}
            disabled={!detected}
            onPress={() => {
              if (!detected) {
                return;
              }
              onPick(detected);
              onClose();
            }}
            accessibilityRole="button"
          >
            <Text style={styles.confirmText}>تأكيد الموقع</Text>
          </Pressable>
        </View>
      </RtlHost>
    </Modal>
  );
}

const useStyles = createStyles((theme) => ({
  screen: {
    flex: 1,
    backgroundColor: theme.background,
    direction: "rtl",
  },
  header: {
    paddingTop: Platform.OS === "ios" ? 56 : 24,
    paddingHorizontal: 20,
    paddingBottom: 10,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 12,
    borderBottomWidth: 1,
    borderBottomColor: theme.border,
    backgroundColor: theme.surface,
  },
  title: {
    flex: 1,
    color: theme.text,
    fontSize: 18,
    fontWeight: "700",
    writingDirection: "rtl",
    textAlign: "right",
  },
  closeHit: {
    width: 40,
    height: 40,
    borderRadius: 12,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: theme.surfaceMuted,
  },
  hint: {
    paddingHorizontal: 16,
    paddingVertical: 8,
    color: theme.muted,
    fontSize: 12,
    writingDirection: "rtl",
    textAlign: "right",
    backgroundColor: theme.surface,
  },
  web: { flex: 1 },
  footer: {
    padding: 16,
    gap: 10,
    borderTopWidth: 1,
    borderTopColor: theme.border,
    backgroundColor: theme.surface,
  },
  coords: {
    color: theme.text,
    fontSize: 14,
    fontWeight: "700",
    writingDirection: "ltr",
    textAlign: "left",
  },
  footerHint: {
    color: theme.muted,
    fontSize: 12,
    writingDirection: "rtl",
    textAlign: "right",
  },
  confirm: {
    minHeight: 48,
    borderRadius: 12,
    backgroundColor: theme.primaryButton,
    alignItems: "center",
    justifyContent: "center",
  },
  confirmOff: { opacity: 0.45 },
  confirmText: {
    color: theme.onPrimary,
    fontSize: 16,
    fontWeight: "700",
  },
}));
