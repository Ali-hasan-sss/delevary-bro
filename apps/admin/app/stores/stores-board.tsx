"use client";

import {
  STORE_KINDS,
  STORE_KIND_LABELS,
  isStoreKind,
  type PageMeta,
  type StoreKind,
  type StoreView,
} from "@delivery/shared";
import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { ListFilters, Pager } from "../list-controls";
import { Modal } from "../modal";

const KIND_OPTIONS = STORE_KINDS.map((kind) => ({
  value: kind,
  label: STORE_KIND_LABELS[kind],
}));

export function StoresBoard({
  stores,
  page,
  query,
  canManage,
}: {
  stores: StoreView[];
  page: PageMeta;
  query: { q: string; kind: string };
  canManage: boolean;
}) {
  const router = useRouter();
  const [editing, setEditing] = useState<StoreView | "new" | null>(null);
  const [deleting, setDeleting] = useState<StoreView | null>(null);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const [name, setName] = useState("");
  const [kind, setKind] = useState<StoreKind>("SUPERMARKET");
  const [addressLine, setAddressLine] = useState("");
  const [phone, setPhone] = useState("");

  function openNew() {
    setEditing("new");
    setName("");
    setKind("SUPERMARKET");
    setAddressLine("");
    setPhone("");
    setError("");
  }

  function openEdit(row: StoreView) {
    setEditing(row);
    setName(row.name);
    setKind(row.kind);
    setAddressLine(row.addressLine);
    setPhone(row.phone ?? "");
    setError("");
  }

  async function saveStore(event: FormEvent) {
    event.preventDefault();
    if (!editing) {
      return;
    }
    setPending(true);
    setError("");
    const payload = {
      name: name.trim(),
      kind,
      addressLine: addressLine.trim(),
      phone: phone.trim() || null,
    };
    try {
      const response = await fetch(
        editing === "new" ? "/api/stores" : `/api/stores/${editing.id}`,
        {
          method: editing === "new" ? "POST" : "PATCH",
          headers: { "content-type": "application/json" },
          body: JSON.stringify(payload),
        },
      );
      const body: unknown = await response.json().catch(() => null);
      if (!response.ok) {
        setError(messageOf(body, "تعذر حفظ المتجر"));
        setPending(false);
        return;
      }
      setEditing(null);
      setPending(false);
      router.refresh();
    } catch {
      setError("تعذر الاتصال بالخادم");
      setPending(false);
    }
  }

  async function removeStore() {
    if (!deleting) {
      return;
    }
    setPending(true);
    setError("");
    try {
      const response = await fetch(`/api/stores/${deleting.id}`, {
        method: "DELETE",
      });
      if (!response.ok) {
        const body: unknown = await response.json().catch(() => null);
        setError(messageOf(body, "تعذر حذف المتجر"));
        setPending(false);
        return;
      }
      setDeleting(null);
      setPending(false);
      router.refresh();
    } catch {
      setError("تعذر الاتصال بالخادم");
      setPending(false);
    }
  }

  return (
    <>
      <div className="page-head">
        <div>
          <h1>المحلات والمتاجر</h1>
          <p className="lede">احفظ المتجر مع عنوانه ونوعه، والهاتف اختياري.</p>
        </div>
        {canManage ? (
          <button className="button-primary" type="button" onClick={openNew}>
            متجر جديد
          </button>
        ) : null}
      </div>

      <ListFilters
        action="/stores"
        q={query.q}
        placeholder="بحث بالاسم أو العنوان أو الهاتف"
        fields={[
          {
            name: "kind",
            label: "نوع المتجر",
            value: isStoreKind(query.kind) ? query.kind : "",
            options: [{ value: "", label: "كل الأنواع" }, ...KIND_OPTIONS],
          },
        ]}
      />

      {error && !editing && !deleting ? (
        <p className="field-error" role="alert">
          {error}
        </p>
      ) : null}

      <div className="table-scroll">
        <table className="staff-table">
          <colgroup>
            <col />
            <col className="col-status" />
            <col className="col-wide" />
            <col />
            <col className="col-actions" />
          </colgroup>
          <thead>
            <tr>
              <th>الاسم</th>
              <th>النوع</th>
              <th>العنوان</th>
              <th>الهاتف</th>
              <th>إجراء</th>
            </tr>
          </thead>
          <tbody>
            {stores.length === 0 ? (
              <tr>
                <td colSpan={5}>لا محلات بعد</td>
              </tr>
            ) : (
              stores.map((row) => (
                <tr key={row.id}>
                  <td>{row.name}</td>
                  <td>{STORE_KIND_LABELS[row.kind]}</td>
                  <td>{row.addressLine}</td>
                  <td>
                    {row.phone ? <span className="num">{row.phone}</span> : "—"}
                  </td>
                  <td>
                    {canManage ? (
                      <div className="row-actions">
                        <button
                          className="button-quiet"
                          type="button"
                          onClick={() => openEdit(row)}
                        >
                          تعديل
                        </button>
                        <button
                          className="button-quiet"
                          type="button"
                          onClick={() => {
                            setError("");
                            setDeleting(row);
                          }}
                        >
                          حذف
                        </button>
                      </div>
                    ) : (
                      "—"
                    )}
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      <Pager
        action="/stores"
        page={page}
        query={{ q: query.q, kind: query.kind }}
      />

      {editing ? (
        <Modal
          title={editing === "new" ? "متجر جديد" : "تعديل المتجر"}
          onClose={() => setEditing(null)}
        >
          <form className="stack" onSubmit={saveStore}>
            <label className="field">
              <span>الاسم</span>
              <input
                value={name}
                onChange={(event) => setName(event.target.value)}
                required
                maxLength={160}
              />
            </label>
            <label className="field">
              <span>نوع المتجر</span>
              <select
                value={kind}
                onChange={(event) => {
                  const next = event.target.value;
                  if (isStoreKind(next)) {
                    setKind(next);
                  }
                }}
              >
                {STORE_KINDS.map((item) => (
                  <option key={item} value={item}>
                    {STORE_KIND_LABELS[item]}
                  </option>
                ))}
              </select>
            </label>
            <label className="field">
              <span>العنوان</span>
              <input
                value={addressLine}
                onChange={(event) => setAddressLine(event.target.value)}
                required
                maxLength={500}
              />
            </label>
            <label className="field">
              <span>الهاتف (اختياري)</span>
              <input
                className="num"
                value={phone}
                onChange={(event) => setPhone(event.target.value)}
                maxLength={32}
                inputMode="tel"
              />
            </label>
            {error ? (
              <p className="field-error" role="alert">
                {error}
              </p>
            ) : null}
            <div className="modal-actions">
              <button
                className="button-quiet"
                type="button"
                onClick={() => setEditing(null)}
              >
                إلغاء
              </button>
              <button className="button-primary" type="submit" disabled={pending}>
                {pending ? "جاري الحفظ…" : "حفظ"}
              </button>
            </div>
          </form>
        </Modal>
      ) : null}

      {deleting ? (
        <Modal title="تأكيد الحذف" onClose={() => setDeleting(null)}>
          <p>حذف المتجر {deleting.name}؟</p>
          {error ? (
            <p className="field-error" role="alert">
              {error}
            </p>
          ) : null}
          <div className="modal-actions">
            <button
              className="button-quiet"
              type="button"
              onClick={() => setDeleting(null)}
            >
              إلغاء
            </button>
            <button
              className="button-danger"
              type="button"
              disabled={pending}
              onClick={() => void removeStore()}
            >
              {pending ? "جاري الحذف…" : "حذف"}
            </button>
          </div>
        </Modal>
      ) : null}
    </>
  );
}

function messageOf(body: unknown, fallback: string): string {
  if (
    body &&
    typeof body === "object" &&
    "error" in body &&
    body.error &&
    typeof body.error === "object" &&
    "message" in body.error &&
    typeof body.error.message === "string"
  ) {
    return body.error.message;
  }
  return fallback;
}
