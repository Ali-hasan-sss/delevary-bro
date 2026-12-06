import { requireOptionalNativeModule } from "expo-modules-core";

export type WhatsAppTarget = "personal" | "business";

type WhatsappShareNative = {
  installedTargets(): string[];
  shareImage(fileUri: string, phone: string, target: string): Promise<void>;
  shareText(phone: string, message: string, target: string): Promise<void>;
};

function nativeShare(): WhatsappShareNative | null {
  return requireOptionalNativeModule<WhatsappShareNative>("WhatsappShare");
}

/** Null means this build has no native share module, so the system link is used. */
export function listWhatsAppTargets(): WhatsAppTarget[] | null {
  const native = nativeShare();
  if (!native) {
    return null;
  }
  return native.installedTargets().filter(
    (item): item is WhatsAppTarget =>
      item === "personal" || item === "business",
  );
}

export function shareWhatsAppImage(
  fileUri: string,
  phone: string,
  target: WhatsAppTarget,
): Promise<void> {
  const native = nativeShare();
  if (!native) {
    return Promise.reject(new Error("native module missing"));
  }
  return native.shareImage(fileUri, phone, target);
}

export function shareWhatsAppText(
  phone: string,
  message: string,
  target: WhatsAppTarget,
): Promise<void> {
  const native = nativeShare();
  if (!native) {
    return Promise.reject(new Error("native module missing"));
  }
  return native.shareText(phone, message, target);
}
