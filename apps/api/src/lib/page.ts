import {
  DEFAULT_PAGE_SIZE,
  MAX_PAGE_SIZE,
  type PageQuery,
} from "@delivery/shared";
import type { Request } from "express";

function first(value: unknown): string | undefined {
  const raw = Array.isArray(value) ? value[0] : value;
  return typeof raw === "string" ? raw : undefined;
}

function positive(value: string | undefined, fallback: number): number {
  if (!value || !/^\d+$/.test(value)) {
    return fallback;
  }
  const number = Number(value);
  return number >= 1 ? number : fallback;
}

export function readPage(query: Request["query"]): PageQuery {
  const pageSize = Math.min(
    positive(first(query.pageSize), DEFAULT_PAGE_SIZE),
    MAX_PAGE_SIZE,
  );
  return {
    page: positive(first(query.page), 1),
    pageSize,
  };
}

export function readText(query: Request["query"], key: string): string {
  return (first(query[key]) ?? "").trim().slice(0, 80);
}
