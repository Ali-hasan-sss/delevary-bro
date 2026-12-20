"use client";

import type { PageMeta } from "@delivery/shared";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useRef, useState } from "react";

export type FilterField = {
  name: string;
  label: string;
  value: string;
  options: { value: string; label: string }[];
};

export function ListFilters({
  action,
  q,
  placeholder,
  fields,
  preserve,
}: {
  action: string;
  q: string;
  placeholder: string;
  fields: FilterField[];
  preserve?: Record<string, string>;
}) {
  const router = useRouter();
  const current = useSearchParams();
  const currentRef = useRef(current);
  const fieldsRef = useRef(fields);
  const preserveRef = useRef(preserve);
  currentRef.current = current;
  fieldsRef.current = fields;
  preserveRef.current = preserve;
  const incoming = `${q}\n${fields.map((field) => field.value).join("\n")}`;
  const [text, setText] = useState(q);
  const [values, setValues] = useState<Record<string, string>>(() =>
    Object.fromEntries(fields.map((field) => [field.name, field.value])),
  );

  useEffect(() => {
    setText(q);
    setValues(Object.fromEntries(fields.map((field) => [field.name, field.value])));
    // The joined values are the stable snapshot of the server filters.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [incoming]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      if (sameQuery(text, values)) {
        return;
      }
      router.replace(hrefOf(text, values));
    }, 400);
    return () => window.clearTimeout(timer);
  }, [text, values, action, router]);

  function sameQuery(nextText: string, nextValues: Record<string, string>): boolean {
    const live = currentRef.current;
    const liveFields = fieldsRef.current;
    if ((live.get("q") ?? "") !== nextText.trim()) {
      return false;
    }
    const kept = preserveRef.current ?? {};
    const fieldsMatch = liveFields.every(
      (field) => (live.get(field.name) ?? "") === (nextValues[field.name] ?? ""),
    );
    return (
      fieldsMatch &&
      Object.entries(kept).every(([key, value]) => (live.get(key) ?? "") === value)
    );
  }

  function hrefOf(nextText: string, nextValues: Record<string, string>): string {
    const params = new URLSearchParams();
    const trimmed = nextText.trim();
    if (trimmed) {
      params.set("q", trimmed);
    }
    for (const [key, value] of Object.entries(preserveRef.current ?? {})) {
      if (value) {
        params.set(key, value);
      }
    }
    for (const field of fieldsRef.current) {
      const value = nextValues[field.name] ?? "";
      if (value) {
        params.set(field.name, value);
      }
    }
    const query = params.toString();
    return query ? `${action}?${query}` : action;
  }

  return (
    <form className="filters" action={action} onSubmit={(event) => event.preventDefault()}>
      <label className="field">
        بحث
        <input
          name="q"
          value={text}
          placeholder={placeholder}
          onChange={(event) => setText(event.target.value)}
        />
      </label>
      {fields.map((field) => (
        <label className="field" key={field.name}>
          {field.label}
          <select
            name={field.name}
            value={values[field.name] ?? ""}
            onChange={(event) => {
              const next = { ...values, [field.name]: event.target.value };
              setValues(next);
              router.replace(hrefOf(text, next));
            }}
          >
            {field.options.map((option) => (
              <option key={option.value || "all"} value={option.value}>
                {option.label}
              </option>
            ))}
          </select>
        </label>
      ))}
      <div className="filter-actions">
        <a className="button-quiet" href={action}>
          مسح
        </a>
      </div>
    </form>
  );
}

export function Pager({
  action,
  page,
  query,
  pageKey = "page",
}: {
  action: string;
  page: PageMeta;
  query: Record<string, string>;
  pageKey?: string;
}) {
  function href(nextPage: number): string {
    const params = new URLSearchParams();
    for (const [key, value] of Object.entries(query)) {
      if (value) {
        params.set(key, value);
      }
    }
    if (nextPage > 1) {
      params.set(pageKey, String(nextPage));
    }
    const text = params.toString();
    return text ? `${action}?${text}` : action;
  }

  return (
    <nav className="pager" aria-label="الصفحات">
      {page.page > 1 ? (
        <a href={href(page.page - 1)}>السابق</a>
      ) : (
        <span className="pager-muted">السابق</span>
      )}
      <span>
        صفحة {page.page} من {page.pageCount} · {page.total} نتيجة
      </span>
      {page.page < page.pageCount ? (
        <a href={href(page.page + 1)}>التالي</a>
      ) : (
        <span className="pager-muted">التالي</span>
      )}
    </nav>
  );
}
