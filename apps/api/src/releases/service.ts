import type { PrismaClient } from "../generated/prisma/index.js";
import { HttpError } from "../middleware/error-handler.js";
import { deleteAppReleaseFile } from "./storage.js";
import {
  isValidAppVersion,
  type ReleasePlatform,
} from "./policy.js";

const SETTINGS_ID = "default";

export type ReleaseView = {
  id: string;
  platform: string;
  version: string;
  notes: string;
  filename: string;
  fileSize: number;
  url: string;
  createdAt: string;
};

function publicUrl(apiBase: string, filename: string): string {
  return `${apiBase.replace(/\/+$/, "")}/app-releases/${encodeURIComponent(filename)}`;
}

function viewOf(
  row: {
    id: string;
    platform: string;
    version: string;
    notes: string;
    filename: string;
    fileSize: number;
    createdAt: Date;
  },
  apiBase: string,
): ReleaseView {
  return {
    id: row.id,
    platform: row.platform,
    version: row.version,
    notes: row.notes,
    filename: row.filename,
    fileSize: row.fileSize,
    url: publicUrl(apiBase, row.filename),
    createdAt: row.createdAt.toISOString(),
  };
}

export async function listAppReleases(
  prisma: PrismaClient,
  apiBase: string,
  platform?: ReleasePlatform,
): Promise<ReleaseView[]> {
  const rows = await prisma.appRelease.findMany({
    where: platform ? { platform } : {},
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
  });
  return rows.map((row) => viewOf(row, apiBase));
}

async function ensurePolicy(prisma: PrismaClient) {
  return prisma.appVersionPolicy.upsert({
    where: { id: SETTINGS_ID },
    create: { id: SETTINGS_ID },
    update: {},
  });
}

export async function setMinVersion(
  prisma: PrismaClient,
  minVersion: string,
  updatedById?: string,
) {
  const version = minVersion.trim();
  if (!isValidAppVersion(version)) {
    throw new HttpError(
      400,
      "validation_error",
      "صيغة رقم النسخة غير صالحة. استخدم مثل 1.0.12",
    );
  }
  await ensurePolicy(prisma);
  return prisma.appVersionPolicy.update({
    where: { id: SETTINGS_ID },
    data: { minVersion: version, updatedById: updatedById ?? null },
  });
}

export async function saveUploadedAppRelease(
  prisma: PrismaClient,
  input: {
    platform: ReleasePlatform;
    version: string;
    notes: string;
    filename: string;
    fileSize: number;
    apiBase: string;
    createdById?: string;
    requireUpdate: boolean;
  },
) {
  const version = input.version.trim();
  if (!isValidAppVersion(version) || version === "0.0.0") {
    throw new HttpError(400, "validation_error", "أدخل رقم إصدار صالح مثل 1.0.3");
  }
  const url = publicUrl(input.apiBase, input.filename);
  const release = await prisma.appRelease.create({
    data: {
      platform: input.platform,
      version,
      notes: input.notes.trim().slice(0, 2000),
      filename: input.filename,
      fileSize: Math.max(0, Math.round(input.fileSize || 0)),
      createdById: input.createdById ?? null,
    },
  });
  await ensurePolicy(prisma);
  const policy = await prisma.appVersionPolicy.update({
    where: { id: SETTINGS_ID },
    data: {
      ...(input.platform === "android" ? { androidUrl: url } : { iosUrl: url }),
      ...(input.requireUpdate ? { minVersion: version } : {}),
      updatedById: input.createdById ?? null,
    },
  });
  return { release: viewOf(release, input.apiBase), policy };
}

export async function deleteAppRelease(
  prisma: PrismaClient,
  id: string,
  apiBase: string,
) {
  const row = await prisma.appRelease.findUnique({ where: { id } });
  if (!row) {
    throw new HttpError(404, "not_found", "النسخة غير موجودة");
  }
  await prisma.appRelease.delete({ where: { id: row.id } });
  try {
    deleteAppReleaseFile(row.filename);
  } catch {
    // The file may already be gone.
  }
  const policy = await ensurePolicy(prisma);
  const currentUrl = row.platform === "android" ? policy.androidUrl : policy.iosUrl;
  const deletedUrl = publicUrl(apiBase, row.filename);
  if (
    currentUrl === deletedUrl ||
    currentUrl.endsWith(`/app-releases/${encodeURIComponent(row.filename)}`)
  ) {
    const latest = await prisma.appRelease.findFirst({
      where: { platform: row.platform },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    });
    const nextUrl = latest ? publicUrl(apiBase, latest.filename) : "";
    await prisma.appVersionPolicy.update({
      where: { id: SETTINGS_ID },
      data: row.platform === "android" ? { androidUrl: nextUrl } : { iosUrl: nextUrl },
    });
  }
  return { ok: true as const, id: row.id };
}
