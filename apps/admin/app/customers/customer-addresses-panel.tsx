"use client";

import type { CustomerAddressView, CustomerDetail } from "@delivery/shared";
import { useState, type FormEvent } from "react";
import { Modal } from "../modal";
import { OrderMap } from "../orders/order-map";

type AddressDraft = {
  label: string;
  areaLabel: string;
  addressLine: string;
  isDefault: boolean;
  point: { latitude: number; longitude: number } | null;
};

const emptyDraft = (): AddressDraft => ({
  label: "",
  areaLabel: "",
  addressLine: "",
  isDefault: false,
  point: null,
});

function draftFrom(row: CustomerAddressView): AddressDraft {
  return {
    label: row.label ?? "",
    areaLabel: row.areaLabel ?? "",
    addressLine: row.addressLine ?? "",
    isDefault: row.isDefault,
    point:
      row.latitude !== null && row.longitude !== null
        ? { latitude: row.latitude, longitude: row.longitude }
        : null,
  };
}

export function CustomerAddressesPanel({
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
  const [editing, setEditing] = useState<CustomerAddressView | "new" | null>(
    null,
  );
  const [deleting, setDeleting] = useState<CustomerAddressView | null>(null);
  const [draft, setDraft] = useState<AddressDraft>(emptyDraft);

  function openNew() {
    setDraft(emptyDraft());
    setEditing("new");
    setError("");
  }

  function openEdit(row: CustomerAddressView) {
    setDraft(draftFrom(row));
    setEditing(row);
    setError("");
  }

  async function saveAddress(event: FormEvent) {
    event.preventDefault();
    if (!editing) {
      return;
    }
    setPending(true);
    setError("");
    const payload = {
      label: draft.label.trim() || null,
      areaLabel: draft.areaLabel.trim() || null,
      addressLine: draft.addressLine.trim() || null,
      latitude: draft.point?.latitude ?? null,
      longitude: draft.point?.longitude ?? null,
      isDefault: draft.isDefault,
    };
    try {
      const response =
        editing === "new"
          ? await fetch(`/api/customers/${customer.id}/addresses`, {
              method: "POST",
              headers: { "content-type": "application/json" },
              body: JSON.stringify(payload),
            })
          : await fetch(
              `/api/customers/${customer.id}/addresses/${editing.id}`,
              {
                method: "PATCH",
                headers: { "content-type": "application/json" },
                body: JSON.stringify(payload),
              },
            );
      if (!response.ok) {
        const body: unknown = await response.json().catch(() => null);
        setError(
          messageOf(
            body,
            editing === "new" ? "تعذر إضافة العنوان" : "تعذر حفظ العنوان",
          ),
        );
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

  async function removeAddress() {
    if (!deleting) {
      return;
    }
    setPending(true);
    setError("");
    try {
      const response = await fetch(
        `/api/customers/${customer.id}/addresses/${deleting.id}`,
        { method: "DELETE" },
      );
      if (!response.ok) {
        const body: unknown = await response.json().catch(() => null);
        setError(messageOf(body, "تعذر حذف العنوان"));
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

  return (
    <>
      <div className="page-head">
        <h2>العناوين</h2>
        {canManage ? (
          <button className="button-primary" type="button" onClick={openNew}>
            عنوان جديد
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
            <col />
            <col className="col-metric" />
            <col className="col-actions" />
          </colgroup>
          <thead>
            <tr>
              <th>الوسم</th>
              <th>المنطقة</th>
              <th>العنوان</th>
              <th>موقع</th>
              <th>إجراء</th>
            </tr>
          </thead>
          <tbody>
            {customer.addresses.length === 0 ? (
              <tr>
                <td colSpan={5}>لا عناوين</td>
              </tr>
            ) : (
              customer.addresses.map((row) => (
                <tr key={row.id}>
                  <td>
                    {row.label || "—"}
                    {row.isDefault ? " · افتراضي" : ""}
                  </td>
                  <td>{row.areaLabel || "—"}</td>
                  <td>{row.addressLine || "—"}</td>
                  <td>
                    {row.latitude !== null && row.longitude !== null ? (
                      <span className="num">
                        {row.latitude.toFixed(5)}, {row.longitude.toFixed(5)}
                      </span>
                    ) : (
                      "—"
                    )}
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
          title={editing === "new" ? "عنوان جديد" : "تعديل العنوان"}
          onClose={() => setEditing(null)}
          wide
        >
          <form className="stack" onSubmit={saveAddress}>
            {error ? (
              <p className="field-error" role="alert">
                {error}
              </p>
            ) : null}
            <label className="field">
              <span>الوسم</span>
              <input
                value={draft.label}
                onChange={(event) =>
                  setDraft((current) => ({
                    ...current,
                    label: event.target.value,
                  }))
                }
                placeholder="منزل، عمل…"
                maxLength={80}
              />
            </label>
            <label className="field">
              <span>المنطقة</span>
              <input
                value={draft.areaLabel}
                onChange={(event) =>
                  setDraft((current) => ({
                    ...current,
                    areaLabel: event.target.value,
                  }))
                }
                maxLength={160}
              />
            </label>
            <label className="field">
              <span>العنوان</span>
              <input
                value={draft.addressLine}
                onChange={(event) =>
                  setDraft((current) => ({
                    ...current,
                    addressLine: event.target.value,
                  }))
                }
                maxLength={500}
              />
            </label>
            <label className="check-row">
              <input
                type="checkbox"
                checked={draft.isDefault}
                onChange={(event) =>
                  setDraft((current) => ({
                    ...current,
                    isDefault: event.target.checked,
                  }))
                }
              />
              <span>عنوان افتراضي</span>
            </label>
            <div className="stack">
              <div className="page-head">
                <p className="meta">الموقع على الخريطة (اختياري) — انقر للتحديد</p>
                {draft.point ? (
                  <button
                    className="button-quiet"
                    type="button"
                    onClick={() =>
                      setDraft((current) => ({ ...current, point: null }))
                    }
                  >
                    إزالة النقطة
                  </button>
                ) : null}
              </div>
              <OrderMap
                point={draft.point}
                onChange={(point) =>
                  setDraft((current) => ({ ...current, point }))
                }
              />
              {draft.point ? (
                <p className="meta">
                  <span className="num">
                    {draft.point.latitude.toFixed(6)},{" "}
                    {draft.point.longitude.toFixed(6)}
                  </span>
                </p>
              ) : null}
            </div>
            <div className="modal-actions">
              <button
                className="button-quiet"
                type="button"
                onClick={() => setEditing(null)}
              >
                إلغاء
              </button>
              <button
                className="button-primary"
                type="submit"
                disabled={pending}
              >
                {pending
                  ? "جاري الحفظ…"
                  : editing === "new"
                    ? "إضافة"
                    : "حفظ"}
              </button>
            </div>
          </form>
        </Modal>
      ) : null}

      {deleting ? (
        <Modal title="تأكيد حذف العنوان" onClose={() => setDeleting(null)}>
          {error ? (
            <p className="field-error" role="alert">
              {error}
            </p>
          ) : null}
          <p>حذف هذا العنوان؟</p>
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
              onClick={() => void removeAddress()}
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
