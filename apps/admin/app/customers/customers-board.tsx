"use client";

import type {
  CustomerDetail,
  CustomerListItem,
  PageMeta,
} from "@delivery/shared";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { ListFilters, Pager } from "../list-controls";
import { Modal } from "../modal";
import { CustomerAddressesPanel } from "./customer-addresses-panel";

export function CustomersBoard({
  customers,
  page,
  query,
  canManage,
}: {
  customers: CustomerListItem[];
  page: PageMeta;
  query: { q: string };
  canManage: boolean;
}) {
  const router = useRouter();
  const [addOpen, setAddOpen] = useState(false);
  const [deleting, setDeleting] = useState<CustomerListItem | null>(null);
  const [addressesFor, setAddressesFor] = useState<CustomerDetail | null>(null);
  const [addressesLoading, setAddressesLoading] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [addressLine, setAddressLine] = useState("");
  const [areaLabel, setAreaLabel] = useState("");

  async function createCustomer(event: FormEvent) {
    event.preventDefault();
    setPending(true);
    setError("");
    try {
      const response = await fetch("/api/customers", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          name: name.trim() || null,
          phone,
          address:
            addressLine.trim() || areaLabel.trim()
              ? {
                  addressLine: addressLine.trim() || null,
                  areaLabel: areaLabel.trim() || null,
                }
              : null,
        }),
      });
      const body: unknown = await response.json().catch(() => null);
      if (!response.ok) {
        setError(messageOf(body, "تعذر إضافة الزبون"));
        setPending(false);
        return;
      }
      setAddOpen(false);
      setName("");
      setPhone("");
      setAddressLine("");
      setAreaLabel("");
      setPending(false);
      router.refresh();
    } catch {
      setError("تعذر الاتصال بالخادم");
      setPending(false);
    }
  }

  async function removeCustomer() {
    if (!deleting) {
      return;
    }
    setPending(true);
    setError("");
    try {
      const response = await fetch(`/api/customers/${deleting.id}`, {
        method: "DELETE",
      });
      if (!response.ok) {
        const body: unknown = await response.json().catch(() => null);
        setError(messageOf(body, "تعذر حذف الزبون"));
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

  async function openAddresses(row: CustomerListItem) {
    setAddressesLoading(true);
    setError("");
    try {
      const response = await fetch(`/api/customers/${row.id}`);
      const body: unknown = await response.json().catch(() => null);
      if (!response.ok) {
        setError(messageOf(body, "تعذر تحميل عناوين الزبون"));
        setAddressesLoading(false);
        return;
      }
      if (
        body &&
        typeof body === "object" &&
        "customer" in body &&
        body.customer &&
        typeof body.customer === "object"
      ) {
        setAddressesFor(body.customer as CustomerDetail);
      } else {
        setError("تعذر قراءة بيانات الزبون");
      }
      setAddressesLoading(false);
    } catch {
      setError("تعذر الاتصال بالخادم");
      setAddressesLoading(false);
    }
  }

  async function refreshAddresses() {
    if (!addressesFor) {
      return;
    }
    const response = await fetch(`/api/customers/${addressesFor.id}`);
    const body: unknown = await response.json().catch(() => null);
    if (
      response.ok &&
      body &&
      typeof body === "object" &&
      "customer" in body &&
      body.customer &&
      typeof body.customer === "object"
    ) {
      setAddressesFor(body.customer as CustomerDetail);
    }
    router.refresh();
  }

  return (
    <>
      <div className="page-head">
        <div>
          <h1>الزبائن</h1>
          <p className="lede">
            سجل الزبائن وعناوينهم. عند إنشاء طلب يُربط الزبون تلقائيًا برقم الهاتف.
          </p>
        </div>
        {canManage ? (
          <button
            className="button-primary"
            type="button"
            onClick={() => setAddOpen(true)}
          >
            زبون جديد
          </button>
        ) : null}
      </div>

      <ListFilters
        action="/customers"
        q={query.q}
        placeholder="الاسم أو الهاتف"
        fields={[]}
      />

      {error ? (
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
            <col className="col-actions" />
          </colgroup>
          <thead>
            <tr>
              <th>الاسم</th>
              <th>الهاتف</th>
              <th>عناوين</th>
              <th>طلبات</th>
              <th>إجراء</th>
            </tr>
          </thead>
          <tbody>
            {customers.length === 0 ? (
              <tr>
                <td colSpan={5}>لا زبائن بعد</td>
              </tr>
            ) : (
              customers.map((row) => (
                <tr key={row.id}>
                  <td>{row.name?.trim() || "بدون اسم"}</td>
                  <td>
                    <span className="num">
                      {(row.phones.length > 0 ? row.phones : [row.phone])
                        .filter(Boolean)
                        .join(" · ")}
                    </span>
                  </td>
                  <td>
                    <span className="num">{row.addressCount}</span>
                  </td>
                  <td>
                    <span className="num">{row.orderCount}</span>
                  </td>
                  <td>
                    <div className="row-actions">
                      <Link
                        className="button-quiet"
                        href={`/customers/${row.id}`}
                      >
                        فتح
                      </Link>
                      <button
                        className="button-quiet"
                        type="button"
                        disabled={addressesLoading}
                        onClick={() => void openAddresses(row)}
                      >
                        العناوين
                      </button>
                      {canManage ? (
                        <button
                          className="button-quiet"
                          type="button"
                          onClick={() => setDeleting(row)}
                        >
                          حذف
                        </button>
                      ) : null}
                    </div>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      <Pager
        action="/customers"
        page={page}
        query={{ q: query.q }}
        filters={[]}
      />

      {addOpen ? (
        <Modal title="زبون جديد" onClose={() => setAddOpen(false)}>
          <form className="stack" onSubmit={createCustomer}>
            <label className="field">
              <span>الاسم</span>
              <input
                value={name}
                onChange={(event) => setName(event.target.value)}
                maxLength={160}
              />
            </label>
            <label className="field">
              <span>الهاتف</span>
              <input
                className="num"
                value={phone}
                onChange={(event) => setPhone(event.target.value)}
                required
                minLength={8}
                maxLength={20}
                inputMode="tel"
              />
            </label>
            <label className="field">
              <span>المنطقة</span>
              <input
                value={areaLabel}
                onChange={(event) => setAreaLabel(event.target.value)}
                maxLength={160}
              />
            </label>
            <label className="field">
              <span>العنوان</span>
              <input
                value={addressLine}
                onChange={(event) => setAddressLine(event.target.value)}
                maxLength={500}
              />
            </label>
            <div className="modal-actions">
              <button
                className="button-quiet"
                type="button"
                onClick={() => setAddOpen(false)}
              >
                إلغاء
              </button>
              <button
                className="button-primary"
                type="submit"
                disabled={pending}
              >
                {pending ? "جاري الحفظ…" : "حفظ"}
              </button>
            </div>
          </form>
        </Modal>
      ) : null}

      {addressesFor ? (
        <Modal
          title={`عناوين ${addressesFor.name?.trim() || addressesFor.phone}`}
          onClose={() => setAddressesFor(null)}
          wide
        >
          <CustomerAddressesPanel
            customer={addressesFor}
            canManage={canManage}
            onChanged={() => void refreshAddresses()}
          />
        </Modal>
      ) : null}

      {deleting ? (
        <Modal title="تأكيد الحذف" onClose={() => setDeleting(null)}>
          <p>
            حذف الزبون{" "}
            <strong>{deleting.name?.trim() || deleting.phone}</strong>؟ لا يمكن
            الحذف إن وُجدت طلبات مرتبطة.
          </p>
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
              onClick={() => void removeCustomer()}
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
