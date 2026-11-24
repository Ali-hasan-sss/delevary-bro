export type GeoPoint = { latitude: number; longitude: number };

function validPoint(latitude: number, longitude: number): GeoPoint | null {
  if (
    !Number.isFinite(latitude) ||
    !Number.isFinite(longitude) ||
    latitude < -90 ||
    latitude > 90 ||
    longitude < -180 ||
    longitude > 180
  ) {
    return null;
  }
  return { latitude, longitude };
}

function pair(a: string, b: string): GeoPoint | null {
  return validPoint(Number(a), Number(b));
}

function decodeMaybe(value: string): string {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

/** Parse WhatsApp / Google Maps / geo: links into coordinates. */
export function parseLocationText(raw: string): GeoPoint | null {
  const text = decodeMaybe(raw.trim());
  if (!text) {
    return null;
  }

  const geo = text.match(/geo:(-?\d+(?:\.\d+)?),(-?\d+(?:\.\d+)?)/i);
  if (geo) {
    return pair(geo[1]!, geo[2]!);
  }

  const at = text.match(/@(-?\d+(?:\.\d+)?),(-?\d+(?:\.\d+)?)/);
  if (at) {
    return pair(at[1]!, at[2]!);
  }

  const bang = text.match(/!3d(-?\d+(?:\.\d+)?)!4d(-?\d+(?:\.\d+)?)/);
  if (bang) {
    return pair(bang[1]!, bang[2]!);
  }

  const q = text.match(
    /[?&](?:q|query|ll)=(-?\d+(?:\.\d+)?)(?:%2C|[,+\s]+)(-?\d+(?:\.\d+)?)/i,
  );
  if (q) {
    return pair(q[1]!, q[2]!);
  }

  const search = text.match(
    /\/maps\/(?:search|place)\/(-?\d+(?:\.\d+)?)(?:%2C|[,+\s]+)(-?\d+(?:\.\d+)?)/i,
  );
  if (search) {
    return pair(search[1]!, search[2]!);
  }

  const dest = text.match(
    /[?&]destination=(-?\d+(?:\.\d+)?)(?:%2C|[,+\s]+)(-?\d+(?:\.\d+)?)/i,
  );
  if (dest) {
    return pair(dest[1]!, dest[2]!);
  }

  const center = text.match(
    /[?&](?:center|sll)=(-?\d+(?:\.\d+)?)(?:%2C|[,+\s]+)(-?\d+(?:\.\d+)?)/i,
  );
  if (center) {
    return pair(center[1]!, center[2]!);
  }

  const plain = text.match(
    /(?:^|[^\d.-])(-?\d{1,2}\.\d{3,})\s*[, ]\s*(-?\d{1,3}\.\d{3,})(?:[^\d.-]|$)/,
  );
  if (plain) {
    return pair(plain[1]!, plain[2]!);
  }

  return null;
}

function firstUrl(raw: string): string | null {
  const match = raw.match(/https?:\/\/[^\s<>"']+/i);
  return match ? match[0].replace(/[),.;]+$/, "") : null;
}

function looksLikeMapsLink(url: string): boolean {
  return /(?:maps\.app\.goo\.gl|goo\.gl\/maps|maps\.google|google\.[^/]+\/maps|google\.com\/maps)/i.test(
    url,
  );
}

/**
 * Parse pasted WhatsApp/Maps text. Resolves short Google links when needed.
 */
export async function resolveLocationText(
  raw: string,
): Promise<GeoPoint | null> {
  const direct = parseLocationText(raw);
  if (direct) {
    return direct;
  }
  const url = firstUrl(raw);
  if (!url || !looksLikeMapsLink(url)) {
    return null;
  }
  const fromUrl = parseLocationText(url);
  if (fromUrl) {
    return fromUrl;
  }
  try {
    const response = await fetch(url, { method: "GET", redirect: "follow" });
    return (
      parseLocationText(response.url) ??
      parseLocationText(await response.text().catch(() => ""))
    );
  } catch {
    return null;
  }
}

export function formatPoint(point: GeoPoint): string {
  return `${point.latitude.toFixed(6)}, ${point.longitude.toFixed(6)}`;
}

/** Deep link that opens the point in Google Maps (app or browser). */
export function googleMapsUrl(point: GeoPoint): string {
  const q = `${point.latitude},${point.longitude}`;
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(q)}`;
}

/**
 * Directions from the device's current location (captain) to the customer pin.
 * Omitting origin lets Google Maps use GPS current position.
 */
export function googleMapsDirectionsUrl(destination: GeoPoint): string {
  const dest = `${destination.latitude},${destination.longitude}`;
  return (
    `https://www.google.com/maps/dir/?api=1` +
    `&destination=${encodeURIComponent(dest)}` +
    `&travelmode=driving`
  );
}

export function pointFromCoords(
  latitude: string | null | undefined,
  longitude: string | null | undefined,
): GeoPoint | null {
  if (!latitude || !longitude) {
    return null;
  }
  return validPoint(Number(latitude), Number(longitude));
}
