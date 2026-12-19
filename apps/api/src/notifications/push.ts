import type { PrismaClient } from "../generated/prisma/index.js";

const EXPO_PUSH_URL = "https://exp.host/--/api/v2/push/send";

type PushMessage = {
  to: string;
  title: string;
  body: string;
  sound: string;
  priority: "high";
  channelId: "orders" | "purchase-edits";
  data: Record<string, string>;
};

type ExpoTicket = {
  status?: string;
  details?: { error?: string };
};

export async function sendPush(
  prisma: PrismaClient,
  userIds: string[],
  message: Omit<PushMessage, "to">,
): Promise<void> {
  const uniqueIds = [...new Set(userIds)];
  if (uniqueIds.length === 0) {
    return;
  }
  const rows = await prisma.expoPushToken.findMany({
    where: { userId: { in: uniqueIds } },
    select: { token: true },
  });
  const tokens = [...new Set(rows.map((row) => row.token))];
  for (let index = 0; index < tokens.length; index += 100) {
    const chunk = tokens.slice(index, index + 100);
    await deliver(prisma, chunk, message);
  }
}

async function deliver(
  prisma: PrismaClient,
  tokens: string[],
  message: Omit<PushMessage, "to">,
): Promise<void> {
  const response = await fetch(EXPO_PUSH_URL, {
    method: "POST",
    headers: {
      accept: "application/json",
      "content-type": "application/json",
    },
    body: JSON.stringify(
      tokens.map((token) => ({
        ...message,
        to: token,
      })),
    ),
    signal: AbortSignal.timeout(8000),
  });
  if (!response.ok) {
    throw new Error(`expo push http ${response.status}`);
  }
  const body: unknown = await response.json().catch(() => null);
  const tickets =
    body &&
    typeof body === "object" &&
    "data" in body &&
    Array.isArray(body.data)
      ? (body.data as ExpoTicket[])
      : [];
  const stale = tickets.flatMap((ticket, index) =>
    ticket.details?.error === "DeviceNotRegistered" && tokens[index]
      ? [tokens[index]]
      : [],
  );
  if (stale.length > 0) {
    await prisma.expoPushToken.deleteMany({
      where: { token: { in: stale } },
    });
  }
  const rejected = tickets.find(
    (ticket) =>
      ticket.status === "error" &&
      ticket.details?.error !== "DeviceNotRegistered",
  );
  if (rejected) {
    throw new Error(
      `expo push rejected ${rejected.details?.error ?? "unknown"}`,
    );
  }
}
