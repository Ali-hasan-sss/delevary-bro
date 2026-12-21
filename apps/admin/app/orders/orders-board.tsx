"use client";

import {
  ORDER_KINDS,
  ORDER_KIND_LABELS,
  ORDER_STATUSES,
  ORDER_STATUS_LABELS,
  deliveryFeeFromStops,
  waitingCharge,
  parsePurchaseLines,
  type CustomerDetail,
  type CustomerSearchHit,
  type OrderDetail,
  type OrderKind,
  type OrderListItem,
  type OrderStatus,
  type PageMeta,
} from "@delivery/shared";
import { Plus, WhatsappLogo } from "@phosphor-icons/react";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { sendInvoiceViaWhatsApp } from "../../lib/invoice-share";
import { ListFilters, Pager } from "../list-controls";
import { Modal } from "../modal";
import { applyLivePatch, useOrderFeed } from "./live-orders";
import { OrderMap } from "./order-map";

type CaptainOption = { id: string; displayName: string };

type DeliveryRates = {
  orderBaseFee: string;
  stopFee: string;
  waitBlockFee: string;
};

type Mode =
  | { kind: "create" }
  | { kind: "edit"; order: OrderListItem }
  | { kind: "purchases"; order: OrderListItem }
  | { kind: "detail"; order: OrderListItem }
  | { kind: "cancel"; order: OrderListItem }
  | { kind: "assign"; order: OrderListItem }
  | { kind: "release"; order: OrderListItem };

/** Pending «معلق», plus every open status that is not «مكتمل» or «ملغى». */
const ROOM_STATUSES: OrderStatus[] = ORDER_STATUSES.filter(
  (status) => status !== "COMPLETED" && status !== "CANCELLED",
);

const STATUS_TABS: { value: string; label: string; statuses: OrderStatus[] }[] = [
  {
    value: ROOM_STATUSES.join(","),
    label: "غرفة الطلبات",
    statuses: ROOM_STATUSES,
  },
  { value: "", label: "الكل", statuses: [...ORDER_STATUSES] },
  { value: "DRAFT", label: ORDER_STATUS_LABELS.DRAFT, statuses: ["DRAFT"] },
  { value: "AVAILABLE", label: ORDER_STATUS_LABELS.AVAILABLE, statuses: ["AVAILABLE"] },
  {
    value: "ASSIGNED,PICKING_UP,PICKED_UP",
    label: ORDER_STATUS_LABELS.ASSIGNED,
    statuses: ["ASSIGNED", "PICKING_UP", "PICKED_UP"],
  },
  { value: "ON_THE_WAY", label: ORDER_STATUS_LABELS.ON_THE_WAY, statuses: ["ON_THE_WAY"] },
  { value: "DELIVERED", label: ORDER_STATUS_LABELS.DELIVERED, statuses: ["DELIVERED"] },
  { value: "COMPLETED", label: ORDER_STATUS_LABELS.COMPLETED, statuses: ["COMPLETED"] },
  { value: "CANCELLED", label: ORDER_STATUS_LABELS.CANCELLED, statuses: ["CANCELLED"] },
];

export function OrdersBoard({
  orders,
  page,
  query,
  counts,
  socketUrl,
  canCreate,
  canUpdate,
  canCancel,
  canAssign,
  canRelease,
  captains,
}: {
  orders: OrderListItem[];
  page: PageMeta;
  query: { q: string; status: string };
  counts: Record<string, number>;
  socketUrl: string;
  canCreate: boolean;
  canUpdate: boolean;
  canCancel: boolean;
  canAssign: boolean;
  canRelease: boolean;
  captains: CaptainOption[];
}) {
  const router = useRouter();
  const [mode, setMode] = useState<Mode | null>(null);
  const [rows, setRows] = useState(orders);
  const [liveCounts, setLiveCounts] = useState(counts);
  const rowsRef = useRef(orders);
  const countsRef = useRef(counts);
  const queryRef = useRef(query);
  rowsRef.current = rows;
  countsRef.current = liveCounts;
  queryRef.current = query;

  useEffect(() => {
    setRows(orders);
    setLiveCounts(counts);
  }, [orders, counts]);

  useOrderFeed(socketUrl, (patch) => {
    const next = applyLivePatch(
      rowsRef.current,
      countsRef.current,
      queryRef.current,
      patch,
    );
    rowsRef.current = next.rows;
    countsRef.current = next.counts;
    setRows(next.rows);
    setLiveCounts(next.counts);
  });

  function closeAndRefresh() {
    setMode(null);
    router.refresh();
  }

  useEffect(() => {
    document
      .querySelector<HTMLButtonElement>(".status-tab.is-selected")
      ?.scrollIntoView({ inline: "nearest", block: "nearest" });
  }, [query.status]);

  return (
    <>
      <div className="page-head">
        <div>
          <h1>الطلبات</h1>
          <p className="lede">
            الأجرة تُحسب عند الإنشاء من النوع ونقاط التوقف. الأحدث تعديلًا يظهر أولًا، والكابتن يضغط تم التسليم بعد الشراء.
          </p>
        </div>
        {canCreate ? (
          <button
            className="button-primary button-with-icon"
            type="button"
            onClick={() => setMode({ kind: "create" })}
          >
            <Plus size={18} aria-hidden="true" />
            طلب جديد
          </button>
        ) : null}
      </div>
      <ListFilters
        action="/orders"
        q={query.q}
        placeholder="رمز، اسم، هاتف، منطقة، أو كابتن"
        fields={[]}
        preserve={query.status ? { status: query.status } : undefined}
      />
      <div className="status-tabs" role="tablist" aria-label="حالات الطلب">
        {STATUS_TABS.map((tab) => {
          const selected = tabSelected(query.status, tab);
          const count = tab.statuses.reduce(
            (sum, status) => sum + (liveCounts[status] ?? 0),
            0,
          );
          return (
            <button
              key={tab.value || "all"}
              className={selected ? "status-tab is-selected" : "status-tab"}
              type="button"
              role="tab"
              aria-selected={selected}
              onClick={() => selectStatus(router, query.q, tab.value)}
            >
              {tab.label}
              <span className="num">{count}</span>
            </button>
          );
        })}
      </div>
      {rows.length === 0 ? (
        <p className="meta">لا توجد طلبات</p>
      ) : (
        <ul className="order-cards">
          {rows.map((order) => (
            <li key={order.id} className="order-card">
              <div className="order-card-head">
                <span className="num">{order.code}</span>
                <span className={statusClass(order.status)}>
                  {ORDER_STATUS_LABELS[order.status]}
                </span>
              </div>
              <h2>{order.customerName ?? "بدون اسم"}</h2>
              <p className="num">{order.customerPhone}</p>
              <p className="meta">
                {ORDER_KIND_LABELS[order.kind]} · توقفات{" "}
                <span className="num">{order.stopCount}</span>
                {" · "}
                {order.assignedCaptainName ?? "بلا كابتن"}
              </p>
              <p className="meta">جلب المشتريات: {order.areaLabel ?? "—"}</p>
              <p>
                أجرة التوصيل{" "}
                <span className="num">{order.deliveryFee ?? "—"}</span>
              </p>
              <div className="row-actions">
                <button
                  className="button-quiet"
                  type="button"
                  onClick={() => setMode({ kind: "purchases", order })}
                >
                  عرض المشتريات
                </button>
                <button
                  className="button-quiet"
                  type="button"
                  onClick={() => setMode({ kind: "detail", order })}
                >
                  التفاصيل
                </button>
                {canUpdate && canReviseOrder(order.status) ? (
                  <button
                    className="button-quiet"
                    type="button"
                    onClick={() => setMode({ kind: "edit", order })}
                  >
                    تعديل المشتريات
                  </button>
                ) : null}
                {canAssign && order.status === "AVAILABLE" ? (
                  <button
                    className="button-quiet"
                    type="button"
                    onClick={() => setMode({ kind: "assign", order })}
                  >
                    إسناد
                  </button>
                ) : null}
                {canRelease && order.status === "ASSIGNED" ? (
                  <button
                    className="button-quiet"
                    type="button"
                    onClick={() => setMode({ kind: "release", order })}
                  >
                    إفلات
                  </button>
                ) : null}
                {canCancel && canCancelOrder(order.status) ? (
                  <button
                    className="button-danger"
                    type="button"
                    onClick={() => setMode({ kind: "cancel", order })}
                  >
                    إلغاء
                  </button>
                ) : null}
              </div>
            </li>
          ))}
        </ul>
      )}
      <Pager action="/orders" page={page} query={query} />
      {mode?.kind === "create" ? (
        <CreateOrder onClose={() => setMode(null)} onDone={closeAndRefresh} />
      ) : null}
      {mode?.kind === "edit" ? (
        <EditPurchases
          order={mode.order}
          onClose={() => setMode(null)}
          onDone={closeAndRefresh}
        />
      ) : null}
      {mode?.kind === "purchases" ? (
        <PurchasesModal order={mode.order} onClose={() => setMode(null)} />
      ) : null}
      {mode?.kind === "detail" ? (
        <OrderDetailModal orderId={mode.order.id} onClose={() => setMode(null)} />
      ) : null}
      {mode?.kind === "cancel" ? (
        <ReasonModal
          title="إلغاء الطلب"
          confirm="تأكيد الإلغاء"
          path={`/api/orders/${mode.order.id}/cancel`}
          notice={`سيتم إلغاء الطلب ${mode.order.code} (${ORDER_STATUS_LABELS[mode.order.status]}). لا يمكن التراجع عن هذا الإجراء.`}
          onClose={() => setMode(null)}
          onDone={closeAndRefresh}
        />
      ) : null}
      {mode?.kind === "release" ? (
        <ReasonModal
          title="إعادة الطلب للمتاح"
          confirm="إفلات"
          path={`/api/orders/${mode.order.id}/release`}
          onClose={() => setMode(null)}
          onDone={closeAndRefresh}
        />
      ) : null}
      {mode?.kind === "assign" ? (
        <AssignModal
          orderId={mode.order.id}
          captains={captains}
          onClose={() => setMode(null)}
          onDone={closeAndRefresh}
        />
      ) : null}
    </>
  );
}

function tabSelected(
  current: string,
  tab: { value: string; statuses: OrderStatus[] },
): boolean {
  if (!current) {
    return tab.value === "";
  }
  if (tab.value === current) {
    return true;
  }
  if (tab.value === "") {
    return false;
  }
  const parts = current.split(",");
  return (
    parts.length === tab.statuses.length &&
    parts.every((part) => tab.statuses.includes(part as OrderStatus))
  );
}

function selectStatus(
  router: ReturnType<typeof useRouter>,
  q: string,
  status: string,
): void {
  const params = new URLSearchParams();
  if (q) {
    params.set("q", q);
  }
  if (status) {
    params.set("status", status);
  }
  const text = params.toString();
  router.replace(text ? `/orders?${text}` : "/orders");
}

function canReviseOrder(status: OrderStatus): boolean {
  return (
    status === "AVAILABLE" ||
    status === "ASSIGNED" ||
    status === "PICKING_UP" ||
    status === "PICKED_UP" ||
    status === "ON_THE_WAY"
  );
}

function statusClass(status: OrderStatus): string {
  if (status === "CANCELLED") {
    return "status status-down";
  }
  if (status === "COMPLETED" || status === "DELIVERED") {
    return "status status-ok";
  }
  if (status === "AVAILABLE") {
    return "status status-warn";
  }
  return "status";
}

function canCancelOrder(status: OrderStatus): boolean {
  return status !== "CANCELLED" && status !== "COMPLETED";
}

type CreateFieldKey =
  | "customerPhone"
  | "stopCount"
  | "externalBaseFee"
  | "purchases";

const CREATE_FIELD_ORDER: CreateFieldKey[] = [
  "customerPhone",
  "stopCount",
  "externalBaseFee",
  "purchases",
];

function CreateOrder({
  onClose,
  onDone,
}: {
  onClose: () => void;
  onDone: () => void;
}) {
  const [error, setError] = useState("");
  const [pending, setPending] = useState(false);
  const [customerName, setCustomerName] = useState("");
  const [customerPhone, setCustomerPhone] = useState("");
  const [customerId, setCustomerId] = useState<string | null>(null);
  const [customerAddressId, setCustomerAddressId] = useState<string | null>(
    null,
  );
  const [newAddressMode, setNewAddressMode] = useState(false);
  const [matchedCustomer, setMatchedCustomer] =
    useState<CustomerDetail | null>(null);
  const [phoneKnown, setPhoneKnown] = useState(false);
  const [phoneSuggestions, setPhoneSuggestions] = useState<
    CustomerSearchHit[]
  >([]);
  const [attachOpen, setAttachOpen] = useState(false);
  const [attachQuery, setAttachQuery] = useState("");
  const [attachHits, setAttachHits] = useState<CustomerSearchHit[]>([]);
  const [attachPending, setAttachPending] = useState(false);
  const [attachedHit, setAttachedHit] = useState<CustomerSearchHit | null>(
    null,
  );
  const [lookupPending, setLookupPending] = useState(false);
  const [purchases, setPurchases] = useState("");
  const [purchasePlace, setPurchasePlace] = useState("");
  const [addressLine, setAddressLine] = useState("");
  const [internalNotes, setInternalNotes] = useState("");
  const [kind, setKind] = useState<OrderKind>("INTERNAL");
  const [stopCount, setStopCount] = useState("");
  const [externalBaseFee, setExternalBaseFee] = useState("");
  const [fieldErrors, setFieldErrors] = useState<
    Partial<Record<CreateFieldKey, string>>
  >({});
  const [rates, setRates] = useState<DeliveryRates | null>(null);
  const [point, setPoint] = useState<{ latitude: number; longitude: number } | null>(
    null,
  );
  const fieldRefs = useRef<Partial<Record<CreateFieldKey, HTMLElement | null>>>(
    {},
  );

  useEffect(() => {
    let active = true;
    void fetch("/api/settings").then(async (response) => {
      const body: unknown = await response.json().catch(() => null);
      if (!active || !response.ok || !isSettingsBody(body)) {
        return;
      }
      setRates({
        orderBaseFee: body.settings.orderBaseFee,
        stopFee: body.settings.stopFee,
        waitBlockFee: body.settings.waitBlockFee,
      });
    });
    return () => {
      active = false;
    };
  }, []);

  async function applyCustomerSelection(
    hit: CustomerSearchHit,
    options?: { fillPhone?: boolean; asAttach?: boolean },
  ) {
    if (options?.fillPhone !== false) {
      setCustomerPhone(hit.phone);
    }
    if (options?.asAttach) {
      setAttachedHit(hit);
      setPhoneKnown(false);
    } else {
      setAttachedHit(null);
      setPhoneKnown(true);
    }
    setCustomerId(hit.id);
    setAttachOpen(false);
    setAttachHits([]);
    setAttachQuery("");
    setPhoneSuggestions([]);
    if (hit.name?.trim()) {
      setCustomerName(hit.name);
    }
    const response = await fetch(`/api/customers/${hit.id}`);
    const body: unknown = await response.json().catch(() => null);
    if (
      response.ok &&
      body &&
      typeof body === "object" &&
      "customer" in body &&
      body.customer &&
      typeof body.customer === "object"
    ) {
      const detail = body.customer as CustomerDetail;
      setMatchedCustomer(detail);
      const preferred =
        detail.addresses.find((row) => row.isDefault) ??
        detail.addresses[0] ??
        null;
      if (preferred) {
        setNewAddressMode(false);
        setCustomerAddressId(preferred.id);
        setAddressLine(preferred.addressLine ?? "");
      } else {
        setCustomerAddressId(null);
        setAddressLine("");
        setNewAddressMode(true);
      }
    }
  }

  useEffect(() => {
    const digits = customerPhone.replace(/\D/g, "");
    if (digits.length < 8) {
      setMatchedCustomer(null);
      setPhoneKnown(false);
      setPhoneSuggestions([]);
      setCustomerId(null);
      setCustomerAddressId(null);
      setNewAddressMode(false);
      setAttachedHit(null);
      setAttachOpen(false);
      setLookupPending(false);
      return;
    }
    setLookupPending(true);
    const timer = window.setTimeout(() => {
      void fetch(
        `/api/customers/phone-suggest?phone=${encodeURIComponent(digits)}`,
      ).then(async (response) => {
        setLookupPending(false);
        const body: unknown = await response.json().catch(() => null);
        const hits =
          response.ok &&
          body &&
          typeof body === "object" &&
          "customers" in body &&
          Array.isArray(body.customers)
            ? (body.customers as CustomerSearchHit[])
            : [];
        setPhoneSuggestions(hits);
        const exact = hits.find((hit) => hit.phone === digits) ?? null;
        if (exact) {
          setAttachedHit(null);
          setAttachOpen(false);
          setAttachHits([]);
          setAttachQuery("");
          void applyCustomerSelection(exact, { fillPhone: false });
          return;
        }
        setPhoneKnown(false);
        setMatchedCustomer(null);
        setCustomerAddressId(null);
        setAttachedHit((current) => {
          if (current) {
            setCustomerId(current.id);
            return current;
          }
          setCustomerId(null);
          return null;
        });
      });
    }, 250);
    return () => window.clearTimeout(timer);
  }, [customerPhone]);

  useEffect(() => {
    if (!attachOpen || phoneKnown) {
      return;
    }
    const q = attachQuery.trim();
    if (q.length < 1) {
      setAttachHits([]);
      setAttachPending(false);
      return;
    }
    setAttachPending(true);
    const timer = window.setTimeout(() => {
      void fetch(`/api/customers/search?q=${encodeURIComponent(q)}`).then(
        async (response) => {
          setAttachPending(false);
          const body: unknown = await response.json().catch(() => null);
          if (
            response.ok &&
            body &&
            typeof body === "object" &&
            "customers" in body &&
            Array.isArray(body.customers)
          ) {
            setAttachHits(body.customers as CustomerSearchHit[]);
          } else {
            setAttachHits([]);
          }
        },
      );
    }, 300);
    return () => window.clearTimeout(timer);
  }, [attachQuery, attachOpen, phoneKnown]);

  const previewFee = previewDeliveryFee(
    kind,
    stopCount,
    externalBaseFee,
    rates,
  );

  const phoneDigits = customerPhone.replace(/\D/g, "");
  const isNewCustomer =
    !phoneKnown &&
    !attachedHit &&
    phoneDigits.length >= 10 &&
    phoneSuggestions.length === 0 &&
    !lookupPending;
  const showPhoneSuggestions =
    !phoneKnown &&
    !attachedHit &&
    phoneDigits.length >= 8 &&
    phoneSuggestions.length > 0;

  function clearFieldError(key: CreateFieldKey) {
    setFieldErrors((current) => {
      if (!current[key]) {
        return current;
      }
      const next = { ...current };
      delete next[key];
      return next;
    });
  }

  function validateFields(): Partial<Record<CreateFieldKey, string>> {
    const next: Partial<Record<CreateFieldKey, string>> = {};
    const phone = customerPhone.replace(/\D/g, "");
    if (phone.length < 10) {
      next.customerPhone = "أدخل رقم هاتف من 10 أرقام";
    } else if (phone.length > 15) {
      next.customerPhone = "رقم الهاتف طويل جدًا";
    }
    const stops = Number(stopCount);
    if (
      !stopCount.trim() ||
      !Number.isInteger(stops) ||
      stops < 1 ||
      stops > 100
    ) {
      next.stopCount = "أدخل عدد نقاط توقف من 1 إلى 100";
    }
    if (kind === "EXTERNAL" && !externalBaseFee.trim()) {
      next.externalBaseFee = "أدخل السعر الأساسي الخارجي";
    }
    return next;
  }

  function scrollToField(key: CreateFieldKey) {
    fieldRefs.current[key]?.scrollIntoView({
      behavior: "smooth",
      block: "center",
    });
  }

  async function selectAttachHit(hit: CustomerSearchHit) {
    await applyCustomerSelection(hit, { fillPhone: false, asAttach: true });
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const nextErrors = validateFields();
    setFieldErrors(nextErrors);
    setError("");
    const firstInvalid = CREATE_FIELD_ORDER.find((key) => nextErrors[key]);
    if (firstInvalid) {
      requestAnimationFrame(() => scrollToField(firstInvalid));
      return;
    }
    setPending(true);
    const stops = Number(stopCount);
    const response = await fetch("/api/orders", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        customerName,
        customerPhone,
        customerId,
        customerAddressId,
        purchases,
        purchasePlace,
        addressLine,
        internalNotes,
        latitude: point?.latitude ?? null,
        longitude: point?.longitude ?? null,
        kind,
        stopCount: stops,
        ...(kind === "EXTERNAL" ? { externalBaseFee } : {}),
      }),
    });
    setPending(false);
    if (!response.ok) {
      const body: unknown = await response.json().catch(() => null);
      setError(messageOf(body));
      return;
    }
    onDone();
  }

  return (
    <Modal title="طلب جديد" onClose={onClose}>
      <form className="stack" noValidate onSubmit={(event) => void submit(event)}>
        <label
          className="field"
          ref={(node) => {
            fieldRefs.current.customerPhone = node;
          }}
        >
          هاتف الزبون
          <input
            name="customerPhone"
            dir="ltr"
            inputMode="tel"
            value={customerPhone}
            aria-invalid={fieldErrors.customerPhone ? true : undefined}
            onChange={(event) => {
              setCustomerPhone(event.target.value);
              clearFieldError("customerPhone");
            }}
          />
          {fieldErrors.customerPhone ? (
            <span className="field-error" role="alert">
              {fieldErrors.customerPhone}
            </span>
          ) : null}
          {lookupPending ? (
            <span className="meta">جاري البحث…</span>
          ) : phoneKnown && matchedCustomer ? (
            <span className="meta">
              زبون مسجّل: {matchedCustomer.name?.trim() || matchedCustomer.phone}
            </span>
          ) : attachedHit ? (
            <span className="meta">
              سيُضاف الرقم لـ {attachedHit.name?.trim() || attachedHit.phone}
            </span>
          ) : isNewCustomer ? (
            <span className="meta">زبون جديد — أدخل العنوان فقط</span>
          ) : phoneDigits.length >= 8 ? (
            <span className="meta">اكتب الرقم أو اختر من الاقتراحات</span>
          ) : null}
          {showPhoneSuggestions ? (
            <ul className="stack">
              {phoneSuggestions.map((hit) => (
                <li key={`${hit.id}-${hit.phone}`}>
                  <button
                    className="button-quiet"
                    type="button"
                    onClick={() => void applyCustomerSelection(hit)}
                    style={{
                      display: "flex",
                      width: "100%",
                      alignItems: "center",
                      gap: 10,
                      justifyContent: "flex-start",
                    }}
                  >
                    <span
                      aria-hidden
                      style={{
                        width: 36,
                        height: 36,
                        borderRadius: 999,
                        background: "#FFEDD5",
                        color: "#9A3412",
                        display: "inline-flex",
                        alignItems: "center",
                        justifyContent: "center",
                        fontWeight: 800,
                        fontSize: 12,
                        flexShrink: 0,
                      }}
                    >
                      {hit.initials}
                    </span>
                      <span style={{ textAlign: "right", flex: 1 }}>
                        <strong>{hit.name?.trim() || "بدون اسم"}</strong>
                        <br />
                        <span className="num">{hit.phone}</span>
                        {(hit.phones?.length ?? 0) > 1 ? (
                          <>
                            <br />
                            <span className="num meta">
                              {hit.phones
                                .filter((phone) => phone !== hit.phone)
                                .join(" · ")}
                            </span>
                          </>
                        ) : null}
                        {hit.addressLabel || hit.addressLine ? (
                          <>
                            <br />
                            <span className="meta">
                              {hit.addressLabel || "عنوان"}
                              {hit.addressLine ? ` — ${hit.addressLine}` : ""}
                            </span>
                          </>
                        ) : null}
                      </span>
                  </button>
                </li>
              ))}
            </ul>
          ) : null}
          {isNewCustomer || (attachedHit && !phoneKnown) ? (
            <button
              className="button-quiet"
              type="button"
              onClick={() => {
                setAttachOpen((open) => !open);
                if (attachedHit) {
                  setAttachedHit(null);
                  setCustomerId(null);
                  setMatchedCustomer(null);
                  setCustomerAddressId(null);
                }
              }}
            >
              {attachOpen
                ? "إلغاء الربط بزبون موجود"
                : "إضافة الرقم لزبون موجود"}
            </button>
          ) : null}
          {attachOpen && !phoneKnown ? (
            <div className="stack">
              <input
                value={attachQuery}
                onChange={(event) => setAttachQuery(event.target.value)}
                placeholder="ابحث باسم الزبون"
              />
              {attachPending ? <span className="meta">جاري البحث…</span> : null}
              <ul className="stack">
                {attachHits.map((hit) => (
                  <li key={hit.id}>
                    <button
                      className="button-quiet"
                      type="button"
                      onClick={() => void selectAttachHit(hit)}
                      style={{
                        display: "flex",
                        width: "100%",
                        alignItems: "center",
                        gap: 10,
                        justifyContent: "flex-start",
                      }}
                    >
                      <span
                        aria-hidden
                        style={{
                          width: 36,
                          height: 36,
                          borderRadius: 999,
                          background: "#FFEDD5",
                          color: "#9A3412",
                          display: "inline-flex",
                          alignItems: "center",
                          justifyContent: "center",
                          fontWeight: 800,
                          fontSize: 12,
                          flexShrink: 0,
                        }}
                      >
                        {hit.initials}
                      </span>
                      <span style={{ textAlign: "right", flex: 1 }}>
                        <strong>{hit.name?.trim() || "بدون اسم"}</strong>
                        <br />
                        <span className="num">{hit.phone}</span>
                        {(hit.phones?.length ?? 0) > 1 ? (
                          <>
                            <br />
                            <span className="num meta">
                              {hit.phones
                                .filter((phone) => phone !== hit.phone)
                                .join(" · ")}
                            </span>
                          </>
                        ) : null}
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
              {!attachPending &&
              attachQuery.trim().length > 0 &&
              attachHits.length === 0 ? (
                <span className="meta">لا نتائج بهذا الاسم</span>
              ) : null}
            </div>
          ) : null}
        </label>
        {!phoneKnown && !attachedHit ? (
          <label className="field">
            اسم الزبون
            <input
              name="customerName"
              maxLength={160}
              placeholder="اختياري"
              value={customerName}
              onChange={(event) => setCustomerName(event.target.value)}
            />
          </label>
        ) : null}
        {matchedCustomer && matchedCustomer.addresses.length > 0 ? (
          <div className="field">
            عنوان محفوظ
            <div className="stack">
              {matchedCustomer.addresses.map((address) => {
                const selected =
                  !newAddressMode && customerAddressId === address.id;
                const title = address.label || address.areaLabel || "عنوان";
                const line = address.addressLine
                  ? address.label && address.areaLabel
                    ? `${address.areaLabel} — ${address.addressLine}`
                    : address.addressLine
                  : address.label
                    ? address.areaLabel
                    : null;
                return (
                  <button
                    key={address.id}
                    className={selected ? "button-primary" : "button-quiet"}
                    type="button"
                    onClick={() => {
                      setNewAddressMode(false);
                      setCustomerAddressId(address.id);
                      setAddressLine(address.addressLine ?? "");
                      if (address.areaLabel) {
                        setPurchasePlace(address.areaLabel);
                      }
                    }}
                    style={{ textAlign: "right" }}
                  >
                    <strong>
                      {title}
                      {address.isDefault ? " · افتراضي" : ""}
                    </strong>
                    {line ? (
                      <>
                        <br />
                        <span className="meta">{line}</span>
                      </>
                    ) : null}
                  </button>
                );
              })}
              <button
                className={newAddressMode ? "button-primary" : "button-quiet"}
                type="button"
                onClick={() => {
                  setNewAddressMode(true);
                  setCustomerAddressId(null);
                  setAddressLine("");
                }}
              >
                عنوان آخر
              </button>
            </div>
            {newAddressMode ? (
              <label className="field" style={{ marginTop: 8 }}>
                العنوان الجديد
                <input
                  name="addressLine"
                  maxLength={500}
                  placeholder="المنطقة ثم تفاصيل العنوان"
                  value={addressLine}
                  onChange={(event) => setAddressLine(event.target.value)}
                />
                <span className="meta">
                  أول كلمة = المنطقة، والتسمية الافتراضية: المنزل — يُضاف عند
                  إنشاء الطلب
                </span>
              </label>
            ) : null}
          </div>
        ) : !phoneKnown ||
          (matchedCustomer && matchedCustomer.addresses.length === 0) ? (
          <label className="field">
            العنوان
            <input
              name="addressLine"
              maxLength={500}
              placeholder="المنطقة ثم تفاصيل العنوان"
              value={addressLine}
              onChange={(event) => setAddressLine(event.target.value)}
            />
            <span className="meta">
              أول كلمة تُحفظ كاسم المنطقة، والوسم الافتراضي: المنزل
            </span>
          </label>
        ) : null}
        <label className="field">
          نوع الطلب
          <select
            value={kind}
            onChange={(event) => {
              const next = event.target.value as OrderKind;
              setKind(next);
              if (next === "INTERNAL") {
                clearFieldError("externalBaseFee");
              }
            }}
          >
            {ORDER_KINDS.map((value) => (
              <option key={value} value={value}>
                {ORDER_KIND_LABELS[value]}
              </option>
            ))}
          </select>
        </label>
        <label
          className="field"
          ref={(node) => {
            fieldRefs.current.stopCount = node;
          }}
        >
          عدد نقاط التوقف
          <input
            dir="ltr"
            inputMode="numeric"
            value={stopCount}
            aria-invalid={fieldErrors.stopCount ? true : undefined}
            onChange={(event) => {
              setStopCount(event.target.value);
              clearFieldError("stopCount");
            }}
          />
          {fieldErrors.stopCount ? (
            <span className="field-error" role="alert">
              {fieldErrors.stopCount}
            </span>
          ) : null}
        </label>
        {kind === "EXTERNAL" ? (
          <label
            className="field"
            ref={(node) => {
              fieldRefs.current.externalBaseFee = node;
            }}
          >
            السعر الأساسي الخارجي
            <input
              dir="ltr"
              inputMode="numeric"
              value={externalBaseFee}
              aria-invalid={fieldErrors.externalBaseFee ? true : undefined}
              onChange={(event) => {
                setExternalBaseFee(event.target.value);
                clearFieldError("externalBaseFee");
              }}
            />
            {fieldErrors.externalBaseFee ? (
              <span className="field-error" role="alert">
                {fieldErrors.externalBaseFee}
              </span>
            ) : null}
          </label>
        ) : null}
        <p className="meta">
          أجرة التوصيل المحسوبة:{" "}
          <span className="num">{previewFee ?? "—"}</span>
        </p>
        <label
          className="field"
          ref={(node) => {
            fieldRefs.current.purchases = node;
          }}
        >
          المشتريات (اختياري)
          <textarea
            name="purchases"
            maxLength={4000}
            rows={5}
            placeholder={"حليب\nخبز\nبيض"}
            value={purchases}
            aria-invalid={fieldErrors.purchases ? true : undefined}
            onChange={(event) => {
              setPurchases(event.target.value);
              clearFieldError("purchases");
            }}
          />
          {fieldErrors.purchases ? (
            <span className="field-error" role="alert">
              {fieldErrors.purchases}
            </span>
          ) : null}
          <span className="meta">
            اختياري — يمكن تركه فارغًا ليضيف الكابتن البنود مع الأسعار، وكل سطر =
            بند
          </span>
        </label>
        <label className="field">
          عنوان جلب المشتريات
          <input
            name="purchasePlace"
            maxLength={160}
            placeholder="اختياري"
            value={purchasePlace}
            onChange={(event) => setPurchasePlace(event.target.value)}
          />
        </label>
        <div className="field">
          الموقع على الخريطة
          <OrderMap point={point} onChange={setPoint} />
          {point ? (
            <button className="button-quiet" type="button" onClick={() => setPoint(null)}>
              مسح الموقع
            </button>
          ) : (
            <p className="meta">اختياري. اضغط على الخريطة لتحديد الموقع.</p>
          )}
        </div>
        <label className="field">
          ملاحظة داخلية
          <input
            name="internalNotes"
            maxLength={500}
            value={internalNotes}
            onChange={(event) => setInternalNotes(event.target.value)}
          />
        </label>
        {error ? (
          <p className="field-error" role="alert">
            {error}
          </p>
        ) : null}
        <div className="filter-actions">
          <button className="button-primary" type="submit" disabled={pending}>
            إنشاء
          </button>
          <button className="button-quiet" type="button" onClick={onClose}>
            إلغاء
          </button>
        </div>
      </form>
    </Modal>
  );
}

function PurchasesModal({
  order,
  onClose,
}: {
  order: OrderListItem;
  onClose: () => void;
}) {
  const [detail, setDetail] = useState<OrderDetail | null>(null);
  const [error, setError] = useState("");
  const [shareBusy, setShareBusy] = useState(false);
  const [shareNote, setShareNote] = useState("");
  const [invoiceMarked, setInvoiceMarked] = useState(false);
  const [waitMinutes, setWaitMinutes] = useState(
    order.waitMinutes > 0 ? String(order.waitMinutes) : "",
  );
  const [rates, setRates] = useState<DeliveryRates | null>(null);
  const [waitBusy, setWaitBusy] = useState(false);

  useEffect(() => {
    let active = true;
    setInvoiceMarked(false);
    void Promise.all([
      fetch("/api/settings").then(async (response) => {
        const body: unknown = await response.json().catch(() => null);
        if (!active || !response.ok || !isSettingsBody(body)) {
          return;
        }
        setRates({
          orderBaseFee: body.settings.orderBaseFee,
          stopFee: body.settings.stopFee,
          waitBlockFee: body.settings.waitBlockFee,
        });
      }),
      fetch(`/api/orders/${order.id}`).then(async (response) => {
        const body: unknown = await response.json().catch(() => null);
        if (!active) {
          return;
        }
        if (!response.ok || !isDetailBody(body)) {
          setError(messageOf(body));
          return;
        }
        setDetail(body.order);
        setWaitMinutes(
          body.order.waitMinutes > 0 ? String(body.order.waitMinutes) : "",
        );
      }),
    ]);
    return () => {
      active = false;
    };
  }, [order.id]);

  const items = detail?.items ?? order.items ?? [];
  const customerPhone = detail?.customerPhone ?? order.customerPhone;
  const customerName = detail?.customerName ?? order.customerName;
  const deliveryFee = detail?.deliveryFee ?? order.deliveryFee;
  const customerTotal = detail?.customerTotal ?? order.customerTotal;
  const invoiceSent =
    invoiceMarked || detail?.invoiceSent || order.invoiceSent;
  const deliveredOrCompleted =
    order.status === "DELIVERED" || order.status === "COMPLETED";
  const canSendInvoice = deliveredOrCompleted && !invoiceSent;
  const purchasesTotal =
    detail?.itemsSubtotal ??
    String(
      items.reduce((sum, item) => sum + Number(item.lineAmount || 0), 0),
    );

  const typedMinutes = waitMinutes.trim() ? Number(waitMinutes) : 0;
  const waitPreview =
    rates &&
    Number.isInteger(typedMinutes) &&
    typedMinutes >= 0 &&
    typedMinutes <= 1440
      ? waitingCharge(typedMinutes, rates.waitBlockFee)
      : null;
  const shownWaitFee =
    canSendInvoice && waitPreview ? waitPreview.fee : detail?.waitFee;
  const shownBilledMinutes =
    canSendInvoice && waitPreview
      ? waitPreview.billedMinutes
      : detail && detail.waitMinutes > 5
        ? Math.floor((detail.waitMinutes - 5) / 5) * 5
        : 0;
  const shownTotal =
    canSendInvoice && waitPreview && detail?.customerTotal
      ? String(
          Number(detail.customerTotal) -
            Number(detail.waitFee || "0") +
            Number(waitPreview.fee),
        )
      : customerTotal;
  const waitDirty =
    !!detail &&
    Number.isInteger(typedMinutes) &&
    typedMinutes !== detail.waitMinutes;

  async function saveWait(): Promise<OrderDetail | null> {
    const minutes = waitMinutes.trim() ? Number(waitMinutes) : 0;
    if (!Number.isInteger(minutes) || minutes < 0 || minutes > 1440) {
      setError("فترة الانتظار من 0 إلى 1440 دقيقة");
      return null;
    }
    if (detail && minutes === detail.waitMinutes) {
      return detail;
    }
    setWaitBusy(true);
    setError("");
    const response = await fetch(`/api/orders/${order.id}`, {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ waitMinutes: minutes }),
    });
    const body: unknown = await response.json().catch(() => null);
    setWaitBusy(false);
    if (!response.ok || !isDetailBody(body)) {
      setError(messageOf(body));
      return null;
    }
    setDetail(body.order);
    return body.order;
  }

  async function sendInvoice() {
    setShareNote("");
    const saved = await saveWait();
    if (!saved) {
      return;
    }
    const savedPurchases =
      saved.itemsSubtotal ??
      String(
        saved.items.reduce((sum, item) => sum + Number(item.lineAmount || 0), 0),
      );
    setShareBusy(true);
    setError("");
    try {
      const note = await sendInvoiceViaWhatsApp({
        code: order.code,
        customerName: saved.customerName,
        customerPhone: saved.customerPhone,
        items: saved.items.map((item) => ({
          description: item.description,
          lineAmount: item.lineAmount,
        })),
        purchasesTotal: savedPurchases,
        waitFee: saved.waitFee,
        waitMinutes: saved.waitMinutes,
        deliveryFee: saved.deliveryFee,
        customerTotal: saved.customerTotal,
      });
      await fetch(`/api/orders/${order.id}/invoice-sent`, { method: "POST" });
      setInvoiceMarked(true);
      setShareNote(note);
    } catch (shareError) {
      setError(
        shareError instanceof Error
          ? shareError.message
          : "تعذر إرسال الفاتورة",
      );
    } finally {
      setShareBusy(false);
    }
  }

  return (
    <Modal title={`مشتريات ${order.code}`} onClose={onClose}>
      <div className="stack">
        {error ? (
          <p className="field-error" role="alert">
            {error}
          </p>
        ) : null}
        <p className="meta">المشتريات</p>
        {items.length === 0 ? (
          <p className="meta">لا توجد بنود</p>
        ) : (
          <div className="purchase-list">
            {items.map((item) => (
              <div key={item.id} className="purchase-item">
                <span>{item.description}</span>
                <span className="num">{item.lineAmount} ل.س</span>
              </div>
            ))}
          </div>
        )}
        <div className="invoice-box">
          <p className="meta">الفاتورة</p>
          <div className="invoice-row">
            <span>مجموع المشتريات</span>
            <span className="num">{purchasesTotal}</span>
          </div>
          {shownWaitFee && shownWaitFee !== "0" ? (
            <div className="invoice-row">
              <span>
                انتظار
                {shownBilledMinutes > 0 ? ` (${shownBilledMinutes} د)` : ""}
              </span>
              <span className="num">{shownWaitFee}</span>
            </div>
          ) : null}
          <div className="invoice-row">
            <span>أجرة التوصيل</span>
            <span className="num">{deliveryFee ?? "—"}</span>
          </div>
          <div className="invoice-row invoice-total">
            <span>الإجمالي</span>
            <span className="num">{shownTotal ?? "—"} ل.س</span>
          </div>
        </div>
        {canSendInvoice ? (
          <label className="field">
            فترة الانتظار بالدقائق
            <input
              inputMode="numeric"
              value={waitMinutes}
              disabled={waitBusy || shareBusy}
              onChange={(event) => setWaitMinutes(event.target.value)}
              placeholder="اختياري"
            />
            <span className="meta">
              أول 5 دقائق مجانية، ثم كل 5 دقائق بسعر{" "}
              <span className="num">{rates?.waitBlockFee ?? "—"}</span> ل.س.
              {waitPreview
                ? ` المحتسب ${waitPreview.billedMinutes} د = ${waitPreview.fee} ل.س.`
                : ""}
            </span>
          </label>
        ) : null}
        {shareNote ? <p className="meta">{shareNote}</p> : null}
        <div className="filter-actions">
          {canSendInvoice && waitDirty ? (
            <button
              className="button-quiet"
              type="button"
              disabled={waitBusy || shareBusy}
              onClick={() => void saveWait()}
            >
              {waitBusy ? "جاري الحفظ…" : "حفظ الانتظار"}
            </button>
          ) : null}
          {canSendInvoice ? (
            <button
              className="button-primary button-with-icon"
              type="button"
              disabled={shareBusy || waitBusy || items.length === 0}
              onClick={() => void sendInvoice()}
            >
              <WhatsappLogo size={18} weight="fill" aria-hidden />
              {shareBusy ? "جاري التجهيز…" : "إرسال الفاتورة"}
            </button>
          ) : deliveredOrCompleted && invoiceSent ? (
            <p className="meta">تم إرسال الفاتورة</p>
          ) : null}
          <button className="button-quiet" type="button" onClick={onClose}>
            إغلاق
          </button>
        </div>
      </div>
    </Modal>
  );
}

function OrderDetailModal({
  orderId,
  onClose,
}: {
  orderId: string;
  onClose: () => void;
}) {
  const [order, setOrder] = useState<OrderDetail | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;
    void fetch(`/api/orders/${orderId}`).then(async (response) => {
      const body: unknown = await response.json().catch(() => null);
      if (!active) {
        return;
      }
      if (!response.ok || !isDetailBody(body)) {
        setError(messageOf(body));
        return;
      }
      setOrder(body.order);
    });
    return () => {
      active = false;
    };
  }, [orderId]);

  return (
    <Modal title="تفاصيل الطلب" onClose={onClose}>
      {error ? (
        <p className="field-error" role="alert">
          {error}
        </p>
      ) : order === null ? (
        <p className="meta">جاري التحميل</p>
      ) : (
        <div className="stack">
          <p>
            <span className="num">{order.code}</span>
            {" · "}
            {ORDER_STATUS_LABELS[order.status]}
          </p>
          <p>
            {order.customerName ?? "بدون اسم"}{" "}
            <span className="num">{order.customerPhone}</span>
          </p>
          <p>
            {ORDER_KIND_LABELS[order.kind]} · توقفات{" "}
            <span className="num">{order.stopCount}</span>
            {order.kind === "EXTERNAL" && order.externalBaseFee ? (
              <>
                {" · أساسي "}
                <span className="num">{order.externalBaseFee}</span>
              </>
            ) : null}
          </p>
          <p>جلب المشتريات: {order.areaLabel ?? "—"}</p>
          <p>عنوان الزبون: {order.addressLine ?? "—"}</p>
          {order.customerLatitude && order.customerLongitude ? (
            <p>
              <a
                href={`https://www.openstreetmap.org/?mlat=${order.customerLatitude}&mlon=${order.customerLongitude}#map=16/${order.customerLatitude}/${order.customerLongitude}`}
              >
                الموقع على الخريطة
              </a>
            </p>
          ) : null}
          <p className="meta">المشتريات</p>
          <div className="purchase-list">
            {order.items.map((item) => (
              <div key={item.id} className="purchase-item">
                <span>{item.description}</span>
                <span className="num">{item.lineAmount} ل.س</span>
              </div>
            ))}
          </div>
          <div className="invoice-box">
            <p className="meta">الفاتورة</p>
            <div className="invoice-row">
              <span>مجموع المشتريات</span>
              <span className="num">{order.itemsSubtotal ?? "—"}</span>
            </div>
            {order.waitFee && order.waitFee !== "0" ? (
              <div className="invoice-row">
                <span>
                  انتظار
                  {order.waitMinutes > 5
                    ? ` (${Math.floor((order.waitMinutes - 5) / 5) * 5} د)`
                    : ""}
                </span>
                <span className="num">{order.waitFee}</span>
              </div>
            ) : null}
            <div className="invoice-row">
              <span>أجرة التوصيل</span>
              <span className="num">{order.deliveryFee ?? "—"}</span>
            </div>
            <div className="invoice-row invoice-total">
              <span>الإجمالي</span>
              <span className="num">{order.customerTotal ?? "—"} ل.س</span>
            </div>
          </div>
          {order.hasReceipt ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              className="receipt"
              src={`/api/orders/${order.id}/receipt`}
              alt="صورة مرفقة"
            />
          ) : null}
          <ol>
            {order.timeline.map((entry) => (
              <li key={`${entry.at}-${entry.toStatus}`}>
                {ORDER_STATUS_LABELS[entry.toStatus]}
                {" · "}
                {entry.actorName}
                {" · "}
                <span className="num">
                  {new Date(entry.at).toLocaleString("ar")}
                </span>
              </li>
            ))}
          </ol>
        </div>
      )}
    </Modal>
  );
}

function EditPurchases({
  order,
  onClose,
  onDone,
}: {
  order: OrderListItem;
  onClose: () => void;
  onDone: () => void;
}) {
  const [error, setError] = useState("");
  const [pending, setPending] = useState(false);
  const [purchasesText, setPurchasesText] = useState(() =>
    (order.items ?? [])
      .flatMap((item) => parsePurchaseLines(item.description))
      .join("\n"),
  );
  const [loadingText, setLoadingText] = useState(true);
  const [stopCount, setStopCount] = useState(String(order.stopCount));
  const [externalBaseFee, setExternalBaseFee] = useState(
    order.externalBaseFee ?? "",
  );
  const [waitMinutes, setWaitMinutes] = useState(
    order.waitMinutes > 0 ? String(order.waitMinutes) : "",
  );
  const [rates, setRates] = useState<DeliveryRates | null>(null);

  useEffect(() => {
    let active = true;
    void Promise.all([
      fetch("/api/settings").then(async (response) => {
        const body: unknown = await response.json().catch(() => null);
        if (!active || !response.ok || !isSettingsBody(body)) {
          return;
        }
        setRates({
          orderBaseFee: body.settings.orderBaseFee,
          stopFee: body.settings.stopFee,
          waitBlockFee: body.settings.waitBlockFee,
        });
      }),
      fetch(`/api/orders/${order.id}`).then(async (response) => {
        const body: unknown = await response.json().catch(() => null);
        if (!active) {
          return;
        }
        if (response.ok && isDetailBody(body)) {
          setPurchasesText(
            body.order.items
              .flatMap((item) => parsePurchaseLines(item.description))
              .join("\n"),
          );
          setWaitMinutes(
            body.order.waitMinutes > 0 ? String(body.order.waitMinutes) : "",
          );
        }
        setLoadingText(false);
      }),
    ]);
    return () => {
      active = false;
    };
  }, [order.id]);

  const previewFee = previewDeliveryFee(
    order.kind,
    stopCount,
    externalBaseFee,
    rates,
  );

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setPending(true);
    setError("");
    const response = await fetch(`/api/orders/${order.id}`, {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        purchases: purchasesText,
        stopCount: Number(stopCount),
        waitMinutes: waitMinutes.trim() ? Number(waitMinutes) : 0,
        ...(order.kind === "EXTERNAL" ? { externalBaseFee } : {}),
      }),
    });
    setPending(false);
    if (!response.ok) {
      const body: unknown = await response.json().catch(() => null);
      setError(messageOf(body));
      return;
    }
    onDone();
  }

  return (
    <Modal title="تعديل المشتريات" onClose={onClose}>
      <form className="stack" onSubmit={(event) => void submit(event)}>
        <p className="meta">
          {order.status === "ON_THE_WAY"
            ? "كل سطر بند. الأسعار السابقة تُحفظ للبنود القديمة، والجديد فقط يحتاج تسعيرًا. تتغير الأجرة إذا زاد عدد نقاط التوقف أو نقص."
            : "كل سطر بند. تتغير الأجرة إذا زاد عدد نقاط التوقف أو نقص."}
        </p>
        <label className="field">
          المشتريات
          <textarea
            name="purchases"
            maxLength={4000}
            rows={5}
            value={purchasesText}
            disabled={loadingText}
            onChange={(event) => setPurchasesText(event.target.value)}
            placeholder={"حليب\nخبز"}
          />
          <span className="meta">يمكن تركها فارغة أو تعديل البنود سطرًا سطرًا</span>
        </label>
        <label className="field">
          عدد نقاط التوقف
          <input
            dir="ltr"
            inputMode="numeric"
            value={stopCount}
            onChange={(event) => setStopCount(event.target.value)}
            required
          />
        </label>
        {order.kind === "EXTERNAL" ? (
          <label className="field">
            السعر الأساسي الخارجي
            <input
              dir="ltr"
              inputMode="numeric"
              value={externalBaseFee}
              onChange={(event) => setExternalBaseFee(event.target.value)}
              required
            />
          </label>
        ) : null}
        <label className="field">
          فترة الانتظار بالدقائق
          <input
            dir="ltr"
            inputMode="numeric"
            value={waitMinutes}
            onChange={(event) => setWaitMinutes(event.target.value)}
            placeholder="اختياري"
          />
          <span className="meta">
            أول 5 دقائق مجانية، ثم كل 5 دقائق بسعر{" "}
            <span className="num">{rates?.waitBlockFee ?? "—"}</span> ل.س.
            {rates && waitMinutes.trim()
              ? (() => {
                  const minutes = Number(waitMinutes);
                  if (!Number.isInteger(minutes) || minutes < 0) {
                    return "";
                  }
                  try {
                    const charge = waitingCharge(minutes, rates.waitBlockFee);
                    return ` المحتسب ${charge.billedMinutes} د = ${charge.fee} ل.س.`;
                  } catch {
                    return "";
                  }
                })()
              : ""}
          </span>
        </label>
        <p className="meta">
          الأجرة الحالية{" "}
          <span className="num">{order.deliveryFee ?? "—"}</span>
          {" · المتوقعة "}
          <span className="num">{previewFee ?? "—"}</span>
        </p>
        {error ? (
          <p className="field-error" role="alert">
            {error}
          </p>
        ) : null}
        <div className="filter-actions">
          <button className="button-primary" type="submit" disabled={pending}>
            حفظ
          </button>
          <button className="button-quiet" type="button" onClick={onClose}>
            تراجع
          </button>
        </div>
      </form>
    </Modal>
  );
}

function ReasonModal({
  title,
  confirm,
  path,
  notice,
  onClose,
  onDone,
}: {
  title: string;
  confirm: string;
  path: string;
  notice?: string;
  onClose: () => void;
  onDone: () => void;
}) {
  const [error, setError] = useState("");
  const [pending, setPending] = useState(false);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setPending(true);
    setError("");
    const response = await fetch(path, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ reason: String(form.get("reason") ?? "") }),
    });
    setPending(false);
    if (!response.ok) {
      const body: unknown = await response.json().catch(() => null);
      setError(messageOf(body));
      return;
    }
    onDone();
  }

  return (
    <Modal title={title} onClose={onClose}>
      <form className="stack" onSubmit={(event) => void submit(event)}>
        {notice ? (
          <p className="confirm-notice" role="status">
            {notice}
          </p>
        ) : null}
        <label className="field">
          السبب
          <input name="reason" required maxLength={240} placeholder="اكتب سبب الإلغاء" />
        </label>
        {error ? (
          <p className="field-error" role="alert">
            {error}
          </p>
        ) : null}
        <div className="filter-actions">
          <button className="button-danger" type="submit" disabled={pending}>
            {confirm}
          </button>
          <button className="button-quiet" type="button" onClick={onClose}>
            تراجع
          </button>
        </div>
      </form>
    </Modal>
  );
}

function AssignModal({
  orderId,
  captains,
  onClose,
  onDone,
}: {
  orderId: string;
  captains: CaptainOption[];
  onClose: () => void;
  onDone: () => void;
}) {
  const [error, setError] = useState("");
  const [pending, setPending] = useState(false);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setPending(true);
    setError("");
    const response = await fetch(`/api/orders/${orderId}/assign`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ captainId: String(form.get("captainId") ?? "") }),
    });
    setPending(false);
    if (!response.ok) {
      const body: unknown = await response.json().catch(() => null);
      setError(messageOf(body));
      return;
    }
    onDone();
  }

  return (
    <Modal title="إسناد الطلب" onClose={onClose}>
      <form className="stack" onSubmit={(event) => void submit(event)}>
        <label className="field">
          الكابتن
          <select name="captainId" required defaultValue="">
            <option value="" disabled>
              اختر كابتنًا متاحًا
            </option>
            {captains.map((captain) => (
              <option key={captain.id} value={captain.id}>
                {captain.displayName}
              </option>
            ))}
          </select>
        </label>
        {captains.length === 0 ? (
          <p className="meta">لا يوجد كابتن متاح ضمن الحد الآن.</p>
        ) : null}
        {error ? (
          <p className="field-error" role="alert">
            {error}
          </p>
        ) : null}
        <div className="filter-actions">
          <button
            className="button-primary"
            type="submit"
            disabled={pending || captains.length === 0}
          >
            إسناد
          </button>
          <button className="button-quiet" type="button" onClick={onClose}>
            إلغاء
          </button>
        </div>
      </form>
    </Modal>
  );
}

function messageOf(body: unknown): string {
  if (body && typeof body === "object" && "error" in body) {
    const error = body.error;
    if (
      error &&
      typeof error === "object" &&
      "message" in error &&
      typeof error.message === "string"
    ) {
      return error.message;
    }
  }
  return "تعذر تنفيذ الإجراء";
}

function isDetailBody(body: unknown): body is { order: OrderDetail } {
  return Boolean(
    body &&
      typeof body === "object" &&
      "order" in body &&
      body.order &&
      typeof body.order === "object",
  );
}

function isSettingsBody(
  body: unknown,
): body is {
  settings: { orderBaseFee: string; stopFee: string; waitBlockFee: string };
} {
  if (!body || typeof body !== "object" || !("settings" in body)) {
    return false;
  }
  const settings = body.settings;
  return Boolean(
    settings &&
      typeof settings === "object" &&
      "orderBaseFee" in settings &&
      "stopFee" in settings &&
      "waitBlockFee" in settings &&
      typeof settings.orderBaseFee === "string" &&
      typeof settings.stopFee === "string" &&
      typeof settings.waitBlockFee === "string",
  );
}

function previewDeliveryFee(
  kind: OrderKind,
  stopCountRaw: string,
  externalBaseFee: string,
  rates: DeliveryRates | null,
): string | null {
  if (!rates) {
    return null;
  }
  const stops = Number(stopCountRaw);
  if (!Number.isInteger(stops) || stops < 1) {
    return null;
  }
  const base = kind === "INTERNAL" ? rates.orderBaseFee : externalBaseFee.trim();
  if (!base) {
    return null;
  }
  try {
    return deliveryFeeFromStops(base, stops, rates.stopFee);
  } catch {
    return null;
  }
}
