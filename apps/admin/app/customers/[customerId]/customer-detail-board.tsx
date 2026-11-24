"use client";

import type { CustomerDetail } from "@delivery/shared";
import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { CustomerAddressesPanel } from "../customer-addresses-panel";
import { CustomerPhonesPanel } from "../customer-phones-panel";

export function CustomerDetailBoard({
  customer,
  canManage,
}: {
  customer: CustomerDetail;
  canManage: boolean;
}) {
  const router = useRouter();
  const [name, setName] = useState(customer.name ?? "");
  const [notes, setNotes] = useState(customer.notes ?? "");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");

  async function saveCustomer(event: FormEvent) {
    event.preventDefault();
    setPending(true);
    setError("");
    try {
      const response = await fetch(`/api/customers/${customer.id}`, {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          name: name.trim() || null,
          notes: notes.trim() || null,
        }),
      });
      if (!response.ok) {
        const body: unknown = await response.json().catch(() => null);
        setError(messageOf(body, "تعذر حفظ الزبون"));
        setPending(false);
        return;
      }
      setPending(false);
      router.refresh();
    } catch {
      setError("تعذر الاتصال بالخادم");
      setPending(false);
    }
  }

  const phonesLabel =
    customer.phones.length > 0
      ? customer.phones.map((row) => row.phone).join(" · ")
      : customer.phone;

  return (
    <>
      <div className="page-head">
        <div>
          <h1>{customer.name?.trim() || "زبون"}</h1>
          <p className="lede">
            <span className="num">{phonesLabel}</span> ·{" "}
            <span className="num">{customer.orderCount}</span> طلبات
          </p>
        </div>
      </div>

      {error ? (
        <p className="field-error" role="alert">
          {error}
        </p>
      ) : null}

      {canManage ? (
        <form className="stack panel" onSubmit={saveCustomer}>
          <h2>البيانات</h2>
          <label className="field">
            <span>الاسم</span>
            <input
              value={name}
              onChange={(event) => setName(event.target.value)}
              maxLength={160}
            />
          </label>
          <label className="field">
            <span>ملاحظات</span>
            <textarea
              value={notes}
              onChange={(event) => setNotes(event.target.value)}
              rows={3}
              maxLength={1000}
            />
          </label>
          <button className="button-primary" type="submit" disabled={pending}>
            {pending ? "جاري الحفظ…" : "حفظ التعديلات"}
          </button>
        </form>
      ) : null}

      <section className="panel">
        <CustomerPhonesPanel
          customer={customer}
          canManage={canManage}
          onChanged={() => router.refresh()}
        />
      </section>

      <section className="panel">
        <CustomerAddressesPanel
          customer={customer}
          canManage={canManage}
          onChanged={() => router.refresh()}
        />
      </section>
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
