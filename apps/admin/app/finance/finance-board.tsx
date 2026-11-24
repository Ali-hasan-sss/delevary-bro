"use client";

import type {
  CaptainCommissionDueView,
  PageMeta,
} from "@delivery/shared";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { ListFilters, Pager } from "../list-controls";
import { Modal } from "../modal";

export function FinanceBoard({
  captains,
  page,
  query,
  canSettle,
}: {
  captains: CaptainCommissionDueView[];
  page: PageMeta;
  query: { q: string };
  canSettle: boolean;
}) {
  const router = useRouter();
  const [pendingId, setPendingId] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [target, setTarget] = useState<CaptainCommissionDueView | null>(null);
  const [fineTarget, setFineTarget] = useState<CaptainCommissionDueView | null>(
    null,
  );
  const [fineAmount, setFineAmount] = useState("");
  const [fineReason, setFineReason] = useState("");
  const [finePending, setFinePending] = useState(false);

  async function settle(row: CaptainCommissionDueView) {
    setPendingId(row.captainId);
    setError("");
    try {
      const response = await fetch(
        `/api/finance/commissions/${row.captainId}/settle`,
        {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            idempotencyKey: `settle-${row.captainId}-${row.totalDue}-${row.orderCount}-${row.finesDue}`,
          }),
        },
      );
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
            : "تعذر تسديد المستحقات";
        setError(message);
        setPendingId(null);
        return;
      }
      setTarget(null);
      setPendingId(null);
      router.refresh();
    } catch {
      setError("تعذر الاتصال بالخادم");
      setPendingId(null);
    }
  }

  async function submitFine() {
    if (!fineTarget || !canSettle) {
      return;
    }
    if (!/^\d+$/.test(fineAmount.trim()) || Number(fineAmount) <= 0) {
      setError("أدخل مبلغ غرامة صالحًا");
      return;
    }
    if (fineReason.trim().length < 2) {
      setError("اكتب سبب الغرامة");
      return;
    }
    setFinePending(true);
    setError("");
    try {
      const response = await fetch("/api/finance/fines", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          captainId: fineTarget.captainId,
          amount: fineAmount.trim(),
          reason: fineReason.trim(),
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
        setFinePending(false);
        return;
      }
      setFineTarget(null);
      setFineAmount("");
      setFineReason("");
      setFinePending(false);
      router.refresh();
    } catch {
      setError("تعذر الاتصال بالخادم");
      setFinePending(false);
    }
  }

  return (
    <>
      <div className="page-head">
        <div>
          <h1>المالية</h1>
          <p className="lede">
            عمولة الشركة والغرامات المترتبة على الكباتن. التسديد يصفّر العمولة
            والغرامات معًا ويُبقي سجل الغرامات.
          </p>
        </div>
      </div>

      <ListFilters
        action="/finance"
        q={query.q}
        placeholder="الاسم أو الهاتف"
        fields={[]}
      />

      {error && !target && !fineTarget ? (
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
            <col className="col-metric" />
            <col className="col-metric" />
            <col className="col-metric" />
            <col className="col-metric" />
            <col className="col-actions" />
          </colgroup>
          <thead>
            <tr>
              <th>الكابتن</th>
              <th>الهاتف</th>
              <th>طلبات</th>
              <th>أجور التوصيل</th>
              <th>العمولة</th>
              <th>الغرامات</th>
              <th>الإجمالي المترتب</th>
              <th>إجراء</th>
            </tr>
          </thead>
          <tbody>
            {captains.length === 0 ? (
              <tr>
                <td colSpan={8}>لا كباتن عليهم مستحقات غير مسددة</td>
              </tr>
            ) : (
              captains.map((row) => (
                <tr key={row.captainId}>
                  <td>
                    <Link href={`/captains/${row.captainId}/fines`}>
                      {row.displayName}
                    </Link>
                  </td>
                  <td>
                    <span className="num">{row.phone ?? "—"}</span>
                  </td>
                  <td>
                    <span className="num">{row.orderCount}</span>
                  </td>
                  <td>
                    <span className="num">{row.deliveryFees}</span>
                  </td>
                  <td>
                    <span className="num">{row.commissionDue}</span>
                  </td>
                  <td>
                    <span className="num">{row.finesDue}</span>
                  </td>
                  <td>
                    <span className="num">{row.totalDue}</span>
                  </td>
                  <td>
                    {canSettle ? (
                      <div className="row-actions">
                        <button
                          className="button-primary"
                          type="button"
                          disabled={pendingId === row.captainId}
                          onClick={() => {
                            setError("");
                            setTarget(row);
                          }}
                        >
                          تسديد
                        </button>
                        <button
                          className="button-quiet"
                          type="button"
                          disabled={finePending}
                          onClick={() => {
                            setError("");
                            setFineAmount("");
                            setFineReason("");
                            setFineTarget(row);
                          }}
                        >
                          تغريم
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

      <Pager page={page} action="/finance" query={query} />

      {target ? (
        <Modal title="تأكيد التسديد" onClose={() => setTarget(null)}>
          <div className="stack">
            <p>
              سيتم تسديد المستحقات على <strong>{target.displayName}</strong>{" "}
              بإجمالي <span className="num">{target.totalDue}</span> ل.س
              (عمولة <span className="num">{target.commissionDue}</span>
              {Number(target.finesDue) > 0 ? (
                <>
                  {" "}
                  + غرامات <span className="num">{target.finesDue}</span>
                </>
              ) : null}
              ) عن <span className="num">{target.orderCount}</span> طلبًا.
            </p>
            <p className="meta">
              بعد التأكيد تُصفَّر العمولة والغرامات المفتوحة، ويبقى سجل الغرامات
              للعرض.
            </p>
            {error ? (
              <p className="field-error" role="alert">
                {error}
              </p>
            ) : null}
            <div className="row-actions">
              <button
                className="button-primary"
                type="button"
                disabled={pendingId === target.captainId}
                onClick={() => void settle(target)}
              >
                {pendingId === target.captainId
                  ? "جارٍ التسديد…"
                  : "تأكيد التسديد الكامل"}
              </button>
              <button
                className="button-quiet"
                type="button"
                disabled={pendingId === target.captainId}
                onClick={() => setTarget(null)}
              >
                إلغاء
              </button>
            </div>
          </div>
        </Modal>
      ) : null}

      {fineTarget ? (
        <Modal
          title={`تغريم ${fineTarget.displayName}`}
          onClose={() => {
            if (!finePending) {
              setFineTarget(null);
            }
          }}
        >
          <div className="stack">
            <label className="field">
              <span>المبلغ (ل.س)</span>
              <input
                className="num"
                inputMode="numeric"
                value={fineAmount}
                onChange={(event) =>
                  setFineAmount(event.target.value.replace(/\D/g, ""))
                }
                placeholder="مثال: 5000"
              />
            </label>
            <label className="field">
              <span>السبب</span>
              <textarea
                rows={3}
                value={fineReason}
                onChange={(event) => setFineReason(event.target.value)}
                placeholder="سبب الغرامة"
              />
            </label>
            <p className="meta">
              تُضاف الغرامة إلى المبلغ المترتب وتُسدَّد مع تسديد العمولة.
            </p>
            {error ? (
              <p className="field-error" role="alert">
                {error}
              </p>
            ) : null}
            <div className="row-actions">
              <button
                className="button-primary"
                type="button"
                disabled={finePending}
                onClick={() => void submitFine()}
              >
                {finePending ? "جارٍ التسجيل…" : "تسجيل الغرامة"}
              </button>
              <button
                className="button-quiet"
                type="button"
                disabled={finePending}
                onClick={() => setFineTarget(null)}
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
