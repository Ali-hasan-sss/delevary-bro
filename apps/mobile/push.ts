import { useEffect } from "react";
import { AppState, Platform } from "react-native";
import Constants from "expo-constants";
import { apiFetch } from "./api";
import type { Session } from "./session";

type NotificationsModule = typeof import("expo-notifications");

let loading: Promise<NotificationsModule | null> | null = null;

function notifications(): Promise<NotificationsModule | null> {
  if (!loading) {
    loading = import("expo-notifications")
      .then((mod) => {
        mod.setNotificationHandler({
          handleNotification: async () => {
            const active = AppState.currentState === "active";
            return {
              shouldShowBanner: true,
              shouldShowList: true,
              shouldPlaySound: !active,
              shouldSetBadge: false,
            };
          },
        });
        return mod;
      })
      .catch(() => null);
  }
  return loading;
}

function projectId(): string | undefined {
  const extra = Constants.expoConfig?.extra;
  const fromExtra =
    extra &&
    typeof extra === "object" &&
    "eas" in extra &&
    extra.eas &&
    typeof extra.eas === "object" &&
    "projectId" in extra.eas &&
    typeof extra.eas.projectId === "string"
      ? extra.eas.projectId
      : undefined;
  return Constants.easConfig?.projectId ?? fromExtra;
}

async function readPushToken(): Promise<string | null> {
  if (Platform.OS === "web") {
    return null;
  }
  const mod = await notifications();
  if (!mod) {
    return null;
  }
  const current = await mod.getPermissionsAsync();
  let granted = current.granted;
  if (!granted) {
    const asked = await mod.requestPermissionsAsync();
    granted = asked.granted;
  }
  if (!granted) {
    return null;
  }
  if (Platform.OS === "android") {
    await mod.setNotificationChannelAsync("orders", {
      name: "الطلبات",
      importance: mod.AndroidImportance.HIGH,
      sound: "default",
      vibrationPattern: [0, 250, 250, 250],
    });
  }
  const id = projectId();
  const token = await mod.getExpoPushTokenAsync(id ? { projectId: id } : undefined);
  return token.data;
}

export function usePushRegistration(
  session: Session,
  onSession: (session: Session) => void,
): void {
  useEffect(() => {
    let active = true;
    void readPushToken()
      .then(async (token) => {
        if (!active || !token) {
          return;
        }
        await apiFetch(
          session,
          "/notifications/token",
          {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({ token }),
          },
          onSession,
        );
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, [session, onSession]);
}

function orderIdOf(data: unknown): string | null {
  if (!data || typeof data !== "object" || !("type" in data) || !("orderId" in data)) {
    return null;
  }
  const record = data as { type?: unknown; orderId?: unknown };
  if (record.type !== "purchase-edit" || typeof record.orderId !== "string") {
    return null;
  }
  return record.orderId;
}

export function listenForPurchaseEdits(handlers: {
  onReceived: (orderId: string) => void;
  onOpened: (orderId: string) => void;
}): () => void {
  let detach = () => undefined;
  let cancelled = false;
  void notifications().then((mod) => {
    if (!mod || cancelled) {
      return;
    }
    const received = mod.addNotificationReceivedListener((notification) => {
      const orderId = orderIdOf(notification.request.content.data);
      if (orderId) {
        handlers.onReceived(orderId);
      }
    });
    const opened = mod.addNotificationResponseReceivedListener((event) => {
      const orderId = orderIdOf(event.notification.request.content.data);
      if (orderId) {
        handlers.onOpened(orderId);
      }
    });
    detach = () => {
      received.remove();
      opened.remove();
    };
  });
  return () => {
    cancelled = true;
    detach();
  };
}
