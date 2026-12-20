"use client";

import type {
  CaptainFineView,
  CaptainProfileView,
  PageMeta,
  StaffOrderView,
} from "@delivery/shared";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Pager } from "../../../list-controls";
import { Modal } from "../../../modal";
import { StaffOrdersTable } from "../../../staff/[userId]/staff-orders-table";

export function CaptainFinesBoard({
  captain,
  companyCommission,
  fines,
  page,
  orders,
  finesPage,
  canFine,
}: {
  captain: CaptainProfileView;
  companyCommission: string;
  fines: CaptainFineView[];
  page: PageMeta;
  orders: { orders: StaffOrderView[]; page: PageMeta } | null;
  finesPage: string;
  canFine: boolean;
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [amount, setAmount] = useState("");
  const [reason, setReason] = useState("");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");

  const openTotal = fines
    .filter((fine) => !fine.settledAt)
    .reduce((sum, fine) => sum + BigInt(fine.amount), BigInt(0));

  async function submitFine() {
    if (!canFine) {
      return;
    }
    if (!/^\d+$/.test(amount.trim()) || Number(amount) <= 0) {
      setError("أدخل مبلغ غرامة صالحًا");
      return;
    }
    if (reason.trim().length < 2) {
      setError("اكتب سبب الغرامة");
      return;
    }
    setPending(true);
    setError("");
    try {
      const response = await fetch("/api/finance/fines", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          captainId: captain.id,
          amount: amount.trim(),
          reason: reason.trim(),
        }),
      });
      if (!response.ok) {
        const body: unknown = await response.json().catch(() => null);
        const message =
          body &&
          typeof body === "object" &&
          "error" in body &&
          body.error &&
          typeof body.error === "object" &&
          "message" in body.error &&
          typeof body.error.message === "string"
            ? body.error.message
            : "تعذر تسجيل الغرامة";
        setError(message);
        setPending(false);
        return;
      }
      setOpen(false);
      setAmount("");
      setReason("");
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
          <p className="eyebrow">
            <Link href="/staff">الموظفون</Link>
            {" · "}
            <Link href={`/captains/${captain.id}`}>ملف الكابتن</Link>
            {" · "}
            <Link href="/finance">المالية</Link>
          </p>
          <h1>غرامات {captain.displayName}</h1>
          <p className="lede">
            الغرامات المفتوحة تُضاف للمبلغ المترتب وتُصفَّر عند تسديد العمولة، مع
            بقاء السجل هنا.
          </p>
        </div>
        {canFine ? (
          <button
            className="button-primary"
            type="button"
            onClick={() => {
              setError("");
              setOpen(true);
            }}
          >
            تغريم
          </button>
        ) : null}
      </div>

      <section className="metric-grid" aria-label="ملخص الغرامات">
        <article className="metric-card metric-card-accent">
          <p className="metric-label">غرامات مفتوحة</p>
          <p className="metric-value">
            <span className="num">{openTotal.toString()}</span>
          </p>
        </article>
        <article className="metric-card">
          <p className="metric-label">إجمالي السجل</p>
          <p className="metric-value">
            <span className="num">{page.total}</span>
          </p>
        </article>
        <article className="metric-card">
          <p className="metric-label">العمولات المترتبة</p>
          <p className="metric-value">
            <span className="num">{companyCommission}</span>
          </p>
        </article>
      </section>

      {error && !open ? (
        <p className="field-error" role="alert">
          {error}
        </p>
      ) : null}

      <div className="table-scroll">
        <table className="staff-table">
          <colgroup>
            <col className="col-metric" />
            <col />
            <col />
            <col />
            <col />
          </colgroup>
          <thead>
            <tr>
              <th>المبلغ</th>
              <th>السبب</th>
              <th>بواسطة</th>
              <th>التاريخ</th>
              <th>الحالة</th>
            </tr>
          </thead>
          <tbody>
            {fines.length === 0 ? (
              <tr>
                <td colSpan={5}>لا غرامات مسجّلة</td>
              </tr>
            ) : (
              fines.map((fine) => (
                <tr key={fine.id}>
                  <td>
                    <span className="num">{fine.amount}</span>
                  </td>
                  <td>{fine.reason}</td>
                  <td>{fine.createdByName}</td>
                  <td>
                    <span className="num">
                      {new Date(fine.createdAt).toLocaleString("ar-SY")}
                    </span>
                  </td>
                  <td>
                    {fine.settledAt ? (
                      <>
                        مسددة ·{" "}
                        <span className="num">
                          {new Date(fine.settledAt).toLocaleString("ar-SY")}
                        </span>
                      </>
                    ) : (
                      "مفتوحة"
                    )}
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      <Pager
        page={page}
        action={`/captains/${captain.id}/fines`}
        query={
          orders && orders.page.page > 1
            ? { ordersPage: String(orders.page.page) }
            : {}
        }
      />

      <section className="card table-card">
        <div className="section-head">
          <div>
            <h2>الطلبات</h2>
            <p className="meta">عمولة كل طلب مسند إلى هذا الكابتن.</p>
          </div>
        </div>
        {orders ? (
          <>
            <StaffOrdersTable orders={orders.orders} />
            <Pager
              page={orders.page}
              pageKey="ordersPage"
              action={`/captains/${captain.id}/fines`}
              query={
                /^\d+$/.test(finesPage) && Number(finesPage) > 1
                  ? { page: finesPage }
                  : {}
              }
            />
          </>
        ) : (
          <p className="meta">تعذر تحميل الطلبات</p>
        )}
      </section>

      {open ? (
        <Modal
          title={`تغريم ${captain.displayName}`}
          onClose={() => {
            if (!pending) {
              setOpen(false);
            }
          }}
        >
          <div className="stack">
            <label className="field">
              <span>المبلغ (ل.س)</span>
              <input
                className="num"
                inputMode="numeric"
                value={amount}
                onChange={(event) =>
                  setAmount(event.target.value.replace(/\D/g, ""))
                }
              />
            </label>
            <label className="field">
              <span>السبب</span>
              <textarea
                rows={3}
                value={reason}
                onChange={(event) => setReason(event.target.value)}
              />
            </label>
            {error ? (
              <p className="field-error" role="alert">
                {error}
              </p>
            ) : null}
            <div className="row-actions">
              <button
                className="button-primary"
                type="button"
                disabled={pending}
                onClick={() => void submitFine()}
              >
                {pending ? "جارٍ التسجيل…" : "تسجيل الغرامة"}
              </button>
              <button
                className="button-quiet"
                type="button"
                disabled={pending}
                onClick={() => setOpen(false)}
              >
                إلغاء
              </button>
            </div>
          </div>
        </Modal>
      ) : null}
    </>
  );
}
