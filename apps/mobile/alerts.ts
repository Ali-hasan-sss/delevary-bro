import { createAudioPlayer, setAudioModeAsync } from "expo-audio";
import { Vibration } from "react-native";
import notificationSound from "./assets/sounds/notifi.mp3";
import purchaseRingSound from "./assets/sounds/ringtone.mp3";

type AlertKind = "newOrder" | "purchaseRing" | "invoice";

const SOURCES: Record<AlertKind, number> = {
  newOrder: notificationSound,
  purchaseRing: purchaseRingSound,
  invoice: notificationSound,
};

let modeReady: Promise<void> | null = null;
let purchaseRinging = false;
let activeStop: (() => void) | null = null;
let activePlayer: {
  remove: () => void;
  pause: () => void;
  loop: boolean;
  volume: number;
  play: () => void;
  addListener: (
    event: "playbackStatusUpdate",
    listener: (status: { didJustFinish: boolean }) => void,
  ) => { remove: () => void };
} | null = null;

function ensureAudioMode(): Promise<void> {
  if (!modeReady) {
    modeReady = setAudioModeAsync({
      playsInSilentMode: true,
      allowsRecording: false,
      shouldPlayInBackground: false,
      shouldRouteThroughEarpiece: false,
      interruptionMode: "duckOthers",
    }).catch(() => undefined);
  }
  return modeReady;
}

function releaseActive(): void {
  Vibration.cancel();
  activeStop?.();
  activeStop = null;
  if (!activePlayer) {
    return;
  }
  try {
    activePlayer.loop = false;
  } catch {
    /* ignore */
  }
  try {
    activePlayer.pause();
  } catch {
    /* ignore */
  }
  try {
    activePlayer.remove();
  } catch {
    /* ignore */
  }
  activePlayer = null;
}

async function playAlert(kind: AlertKind): Promise<void> {
  if (purchaseRinging) {
    return;
  }
  await ensureAudioMode();
  releaseActive();
  const player = createAudioPlayer(SOURCES[kind]);
  activePlayer = player;
  player.volume = 1;
  player.loop = false;
  const subscription = player.addListener("playbackStatusUpdate", (status) => {
    if (status.didJustFinish && activePlayer === player) {
      releaseActive();
    }
  });
  activeStop = () => {
    subscription.remove();
  };
  player.play();
  setTimeout(() => {
    if (activePlayer === player) {
      releaseActive();
    }
  }, 12000);
}

export function startPurchaseRing(): void {
  if (purchaseRinging) {
    return;
  }
  purchaseRinging = true;
  void (async () => {
    await ensureAudioMode();
    releaseActive();
    if (!purchaseRinging) {
      return;
    }
    const player = createAudioPlayer(SOURCES.purchaseRing);
    activePlayer = player;
    player.volume = 1;
    player.loop = true;
    player.play();
    Vibration.vibrate([0, 500, 180, 500, 180, 700], true);
  })();
}

export function stopPurchaseRing(): void {
  purchaseRinging = false;
  releaseActive();
}

export function playNewOrderAlert(): void {
  void playAlert("newOrder");
}

export function playInvoiceAlert(): void {
  void playAlert("invoice");
}
