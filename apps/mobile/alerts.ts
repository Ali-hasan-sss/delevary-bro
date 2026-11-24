import { createAudioPlayer, setAudioModeAsync } from "expo-audio";
import { Vibration } from "react-native";
import invoiceSound from "./assets/sounds/invoice.wav";
import newOrderSound from "./assets/sounds/new-order.wav";
import purchaseRingSound from "./assets/sounds/purchase-ring.wav";

type AlertKind = "newOrder" | "purchaseRing" | "invoice";

const SOURCES: Record<AlertKind, number> = {
  newOrder: newOrderSound,
  purchaseRing: purchaseRingSound,
  invoice: invoiceSound,
};

let modeReady: Promise<void> | null = null;
let activePlayer: {
  remove: () => void;
  pause: () => void;
  loop: boolean;
  volume: number;
  play: () => void;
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
  await ensureAudioMode();
  releaseActive();
  const player = createAudioPlayer(SOURCES[kind]);
  activePlayer = player;
  const isPurchase = kind === "purchaseRing";
  player.volume = 1;
  player.loop = isPurchase;
  player.play();
  if (isPurchase) {
    Vibration.vibrate([0, 500, 180, 500, 180, 700, 220, 500, 180, 700], false);
  }
  const ttl = isPurchase ? 12000 : 3500;
  setTimeout(() => {
    if (activePlayer === player) {
      releaseActive();
    }
  }, ttl);
}

export function playNewOrderAlert(): void {
  void playAlert("newOrder");
}

export function playPurchaseRingAlert(): void {
  void playAlert("purchaseRing");
}

export function playInvoiceAlert(): void {
  void playAlert("invoice");
}
