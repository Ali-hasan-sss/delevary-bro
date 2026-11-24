"use client";

import type { CustomerDetail, CustomerPhoneView } from "@delivery/shared";
import { useState, type FormEvent } from "react";
import { Modal } from "../modal";

type PhoneDraft = {
  phone: string;
  label: string;
  isPrimary: boolean;
};

const emptyDraft = (): PhoneDraft => ({
  phone: "",
  label: "",
  isPrimary: false,
});

function draftFrom(row: CustomerPhoneView): PhoneDraft {
  return {
    phone: row.phone,
    label: row.label ?? "",
    isPrimary: row.isPrimary,
  };
}

export function CustomerPhonesPanel({
  customer,
  canManage,
  onChanged,
}: {
  customer: CustomerDetail;
  canManage: boolean;
  onChanged: () => void;
}) {
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const [editing, setEditing] = useState<CustomerPhoneView | "new" | null>(
    null,
  );
  const [deleting, setDeleting] = useState<CustomerPhoneView | null>(null);
  const [draft, setDraft] = useState<PhoneDraft>(emptyDraft);

  function openNew() {
    setDraft({ ...emptyDraft(), isPrimary: customer.phones.length === 0 });
    setEditing("new");
    setError("");
  }

  function openEdit(row: CustomerPhoneView) {
    setDraft(draftFrom(row));
    setEditing(row);
    setError("");
  }

  async function savePhone(event: FormEvent) {
    event.preventDefault();
    if (!editing) {
      return;
    }
    setPending(true);
    setError("");
    const payload = {
      phone: draft.phone.trim(),
      label: draft.label.trim() || null,
      isPrimary: draft.isPrimary,
    };
    try {
      const response =
        editing === "new"
          ? await fetch(`/api/customers/${customer.id}/phones`, {
              method: "POST",
              headers: { "content-type": "application/json" },
              body: JSON.stringify(payload),
            })
          : await fetch(
              `/api/customers/${customer.id}/phones/${editing.id}`,
              {
                method: "PATCH",
                headers: { "content-type": "application/json" },
                body: JSON.stringify(payload),
              },
            );
      if (!response.ok) {
        const body: unknown = await response.json().catch(() => null);
        setError(messageOf(body, "تعذر حفظ رقم الهاتف"));
        setPending(false);
        return;
      }
      setEditing(null);
      setPending(false);
      onChanged();
    } catch {
      setError("تعذر الاتصال بالخادم");
      setPending(false);
    }
  }

  async function removePhone() {
    if (!deleting) {
      return;
    }
    setPending(true);
    setError("");
    try {
      const response = await fetch(
        `/api/customers/${customer.id}/phones/${deleting.id}`,
        { method: "DELETE" },
      );
      if (!response.ok) {
        const body: unknown = await response.json().catch(() => null);
        setError(messageOf(body, "تعذر حذف رقم الهاتف"));
        setPending(false);
        return;
      }
      setDeleting(null);
      setPending(false);
      onChanged();
    } catch {
      setError("تعذر الاتصال بالخادم");
      setPending(false);
    }
  }

  async function makePrimary(row: CustomerPhoneView) {
    if (row.isPrimary) {
      return;
    }
    setPending(true);
    setError("");
    try {
      const response = await fetch(
        `/api/customers/${customer.id}/phones/${row.id}`,
        {
          method: "PATCH",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ isPrimary: true }),
        },
      );
      if (!response.ok) {
        const body: unknown = await response.json().catch(() => null);
        setError(messageOf(body, "تعذر تعيين الرقم الأساسي"));
        setPending(false);
        return;
      }
      setPending(false);
      onChanged();
    } catch {
      setError("تعذر الاتصال بالخادم");
      setPending(false);
    }
  }

  return (
    <>
      <div className="page-head">
        <div>
          <h2>أرقام الهاتف</h2>
        </div>
        {canManage ? (
          <button className="button-quiet" type="button" onClick={openNew}>
            إضافة رقم
          </button>
        ) : null}
      </div>

      {error && !editing && !deleting ? (
        <p className="field-error" role="alert">
          {error}
        </p>
      ) : null}

      <div className="table-scroll">
        <table className="staff-table">
          <colgroup>
            <col />
            <col />
            <col className="col-metric" />
            <col className="col-actions" />
          </colgroup>
          <thead>
            <tr>
              <th>الرقم</th>
              <th>الوصف</th>
              <th>أساسي</th>
              <th>إجراء</th>
            </tr>
          </thead>
          <tbody>
            {customer.phones.length === 0 ? (
              <tr>
                <td colSpan={4}>لا أرقام</td>
              </tr>
            ) : (
              customer.phones.map((row) => (
                <tr key={row.id}>
                  <td>
                    <span className="num">{row.phone}</span>
                  </td>
                  <td>{row.label || "—"}</td>
                  <td>{row.isPrimary ? "نعم" : "—"}</td>
                  <td>
                    {canManage ? (
                      <div className="row-actions">
                        {!row.isPrimary ? (
                          <button
                            className="button-quiet"
                            type="button"
                            disabled={pending}
                            onClick={() => void makePrimary(row)}
                          >
                            أساسي
                          </button>
                        ) : null}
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
                          onClick={() => setDeleting(row)}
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

      {editing ? (
        <Modal
          title={editing === "new" ? "رقم جديد" : "تعديل الرقم"}
          onClose={() => setEditing(null)}
        >
          <form className="stack" onSubmit={savePhone}>
            {error ? (
              <p className="field-error" role="alert">
                {error}
              </p>
            ) : null}
            <label className="field">
              <span>الهاتف</span>
              <input
                className="num"
                value={draft.phone}
                onChange={(event) =>
                  setDraft((current) => ({
                    ...current,
                    phone: event.target.value,
                  }))
                }
                required
                minLength={8}
                maxLength={20}
                inputMode="tel"
              />
            </label>
            <label className="field">
              <span>وصف (اختياري)</span>
              <input
                value={draft.label}
                onChange={(event) =>
                  setDraft((current) => ({
                    ...current,
                    label: event.target.value,
                  }))
                }
                maxLength={80}
                placeholder="مثلاً: واتساب"
              />
            </label>
            <label className="check-row">
              <input
                type="checkbox"
                checked={draft.isPrimary}
                onChange={(event) =>
                  setDraft((current) => ({
                    ...current,
                    isPrimary: event.target.checked,
                  }))
                }
              />
              <span>رقم أساسي</span>
            </label>
            <button className="button-primary" type="submit" disabled={pending}>
              {pending ? "جاري الحفظ…" : "حفظ"}
            </button>
          </form>
        </Modal>
      ) : null}

      {deleting ? (
        <Modal title="حذف الرقم" onClose={() => setDeleting(null)}>
          <p>
            حذف <span className="num">{deleting.phone}</span>؟
          </p>
          {error ? (
            <p className="field-error" role="alert">
              {error}
            </p>
          ) : null}
          <div className="row-actions">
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
              onClick={() => void removePhone()}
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
