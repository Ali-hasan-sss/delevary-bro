import { useCallback, useEffect, useRef, useState } from "react";
import { AppState, Linking } from "react-native";
import * as Location from "expo-location";
import { apiFetch } from "./api";
import type { Session } from "./session";

const BROADCAST_MS = 60_000;
const MAX_ACCURACY_METERS = 30;
const MAX_FIX_AGE_MS = 20_000;

const gpsOptions = {
  accuracy: Location.Accuracy.BestForNavigation,
  mayShowUserSettingsDialog: true,
} as const;

export type LocationGate =
  | { ok: true }
  | {
      ok: false;
      title: string;
      message: string;
      action: "ask" | "settings" | "wait";
    };

type Sample = {
  latitude: number;
  longitude: number;
  accuracy: number;
};

function preciseSample(position: Location.LocationObject): Sample | null {
  const accuracy = position.coords.accuracy;
  const age = Date.now() - position.timestamp;
  if (
    accuracy === null ||
    !Number.isFinite(accuracy) ||
    accuracy > MAX_ACCURACY_METERS ||
    !Number.isFinite(age) ||
    age > MAX_FIX_AGE_MS
  ) {
    return null;
  }
  return {
    latitude: position.coords.latitude,
    longitude: position.coords.longitude,
    accuracy,
  };
}

async function locationBlock(): Promise<LocationGate | null> {
  const services = await Location.hasServicesEnabledAsync();
  if (!services) {
    return {
      ok: false,
      title: "شغّل الموقع",
      message:
        "خدمة الموقع متوقفة على الجهاز. شغّلها واتركها مفعّلة طوال استخدام التطبيق. لا يمكن العمل بدونها.",
      action: "settings",
    };
  }
  const permission = await Location.getForegroundPermissionsAsync();
  if (permission.status !== "granted") {
    return {
      ok: false,
      title: "موقعك مطلوب أثناء العمل",
      message:
        "يظهر موقعك للمدير والمنسق على الخريطة لتوزيع الطلبات. الموقع يبقى مفعّلاً أثناء استخدام التطبيق، ويُطلب بدقة عالية وليس بشكل تقريبي.",
      action: "ask",
    };
  }
  if (permission.android?.accuracy === "coarse") {
    return {
      ok: false,
      title: "يلزم الموقع الدقيق",
      message:
        "الموقع التقريبي يضعك بعيداً عن مكانك الحقيقي. افتح الإعدادات واختر «الموقع الدقيق» لهذا التطبيق.",
      action: "settings",
    };
  }
  return null;
}

export function useCaptainLocation(
  session: Session,
  onSession: (session: Session) => void,
): { gate: LocationGate; act: () => void } {
  const token = session.accessToken;
  const sessionRef = useRef(session);
  sessionRef.current = session;
  const onSessionRef = useRef(onSession);
  onSessionRef.current = onSession;
  const bestRef = useRef<Sample | null>(null);
  const [retry, setRetry] = useState(0);
  const [gate, setGate] = useState<LocationGate>({
    ok: false,
    title: "جاري التحقق من الموقع",
    message: "يتم التأكد من تشغيل الموقع الدقيق قبل الدخول.",
    action: "wait",
  });

  const send = useCallback(async (sample: Sample) => {
    await apiFetch(
      sessionRef.current,
      "/captains/me/location",
      {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          latitude: sample.latitude,
          longitude: sample.longitude,
        }),
      },
      (next) => {
        sessionRef.current = next;
        onSessionRef.current(next);
      },
    );
  }, []);

  const act = useCallback(() => {
    if (gate.ok || gate.action === "wait") {
      return;
    }
    if (gate.action === "settings") {
      void Linking.openSettings();
      return;
    }
    void Location.requestForegroundPermissionsAsync().finally(() => {
      setRetry((value) => value + 1);
    });
  }, [gate]);

  useEffect(() => {
    let watch: Location.LocationSubscription | null = null;
    let cancelled = false;
    let sentOnce = false;

    async function publishBest() {
      const sample = bestRef.current;
      bestRef.current = null;
      if (!sample || cancelled) {
        return;
      }
      await send(sample);
      sentOnce = true;
    }

    async function start() {
      const block = await locationBlock();
      if (cancelled) {
        return;
      }
      if (block) {
        watch?.remove();
        watch = null;
        bestRef.current = null;
        setGate(block);
        return;
      }
      setGate({ ok: true });
      if (watch) {
        return;
      }
      watch = await Location.watchPositionAsync(
        {
          ...gpsOptions,
          distanceInterval: 5,
          timeInterval: 5_000,
        },
        (position) => {
          const sample = preciseSample(position);
          if (!sample) {
            return;
          }
          if (!bestRef.current || sample.accuracy < bestRef.current.accuracy) {
            bestRef.current = sample;
          }
          if (!sentOnce) {
            void publishBest();
          }
        },
      );
    }

    void start();
    const pulse = setInterval(() => {
      void publishBest();
      void start();
    }, BROADCAST_MS);
    const appState = AppState.addEventListener("change", (state) => {
      if (state === "active") {
        void start();
      }
    });
    return () => {
      cancelled = true;
      clearInterval(pulse);
      watch?.remove();
      appState.remove();
    };
  }, [token, send, retry]);

  return { gate, act };
}
