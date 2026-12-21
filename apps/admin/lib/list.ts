import type { PageMeta } from "@delivery/shared";
import { apiUrl } from "./auth-contract";

export type SearchParams = Record<string, string | string[] | undefined>;

export type ListResult<T> = {
  items: T[];
  page: PageMeta;
  counts: Record<string, number>;
};

export function one(value: string | string[] | undefined): string {
  const raw = Array.isArray(value) ? value[0] : value;
  return (raw ?? "").trim().slice(0, 160);
}

export function toQuery(
  params: SearchParams,
  keys: readonly string[],
): string {
  const search = new URLSearchParams();
  const q = one(params.q);
  if (q) {
    search.set("q", q);
  }
  const page = one(params.page);
  if (/^\d+$/.test(page) && Number(page) > 1) {
    search.set("page", page);
  }
  for (const key of keys) {
    const value = one(params[key]);
    if (value) {
      search.set(key, value);
    }
  }
  const text = search.toString();
  return text ? `?${text}` : "";
}

function isPage(value: unknown): value is PageMeta {
  if (!value || typeof value !== "object") {
    return false;
  }
  const page = value as Record<string, unknown>;
  return ["page", "pageSize", "total", "pageCount"].every(
    (key) => typeof page[key] === "number",
  );
}

export async function loadList<T>(
  access: string,
  path: string,
  key: string,
): Promise<ListResult<T> | null> {
  const response = await fetch(`${apiUrl()}${path}`, {
    headers: { authorization: `Bearer ${access}` },
    cache: "no-store",
  }).catch(() => null);
  if (!response?.ok) {
    return null;
  }
  const body: unknown = await response.json().catch(() => null);
  if (!body || typeof body !== "object") {
    return null;
  }
  const record = body as Record<string, unknown>;
  if (!Array.isArray(record[key]) || !isPage(record.page)) {
    return null;
  }
  return {
    items: record[key] as T[],
    page: record.page,
    counts: readCounts(record.counts),
  };
}

function readCounts(value: unknown): Record<string, number> {
  if (!value || typeof value !== "object") {
    return {};
  }
  const counts: Record<string, number> = {};
  for (const [key, count] of Object.entries(value)) {
    if (typeof count === "number") {
      counts[key] = count;
    }
  }
  return counts;
}
