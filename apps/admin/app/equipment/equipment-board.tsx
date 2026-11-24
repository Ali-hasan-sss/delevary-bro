"use client";

import type {
  EquipmentItemView,
  EquipmentTypeView,
  PageMeta,
  StaffAccount,
} from "@delivery/shared";
import { EQUIPMENT_CONDITIONS } from "@delivery/shared";
import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { ListFilters, Pager } from "../list-controls";
import { Modal } from "../modal";

type Mode =
  | { kind: "create-item" }
  | { kind: "assign"; item: EquipmentItemView }
  | { kind: "return"; item: EquipmentItemView; assignmentId: string };

export function EquipmentBoard({
  items,
  types,
  staff,
  page,
  query,
  canManage,
  canAssign,
  canReturn,
}: {
  items: EquipmentItemView[];
  types: EquipmentTypeView[];
  staff: StaffAccount[];
  page: PageMeta;
  query: { q: string; availableOnly: string };
  canManage: boolean;
  canAssign: boolean;
  canReturn: boolean;
}) {
  const router = useRouter();
  const [mode, setMode] = useState<Mode | null>(null);
  const [error, setError] = useState("");
  const [pending, setPending] = useState(false);
  const [typeId, setTypeId] = useState(types[0]?.id ?? "");
  const [assetCode, setAssetCode] = useState("");
  const [holderUserId, setHolderUserId] = useState(staff[0]?.id ?? "");
  const [condition, setCondition] =
    useState<(typeof EQUIPMENT_CONDITIONS)[number]>("GOOD");
  const [assignmentId, setAssignmentId] = useState("");

  function closeAndRefresh() {
    setMode(null);
    setError("");
    setPending(false);
    router.refresh();
  }

  async function createItem(event: FormEvent) {
    event.preventDefault();
    setPending(true);
    setError("");
    const response = await fetch("/api/equipment/items", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ typeId, assetCode }),
    });
    setPending(false);
    if (!response.ok) {
      const body: unknown = await response.json().catch(() => null);
      setError(messageOf(body, "تعذر تسجيل القطعة"));
      return;
    }
    setAssetCode("");
    closeAndRefresh();
  }

  async function assign(event: FormEvent) {
    event.preventDefault();
    if (!mode || mode.kind !== "assign") {
      return;
    }
    setPending(true);
    setError("");
    const response = await fetch("/api/equipment/assign", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        itemId: mode.item.id,
        holderUserId,
      }),
    });
    setPending(false);
    if (!response.ok) {
      const body: unknown = await response.json().catch(() => null);
      setError(messageOf(body, "تعذر الإسناد"));
      return;
    }
    closeAndRefresh();
  }

  async function returnItem(event: FormEvent) {
    event.preventDefault();
    if (!mode || mode.kind !== "return") {
      return;
    }
    setPending(true);
    setError("");
    const response = await fetch(
      `/api/equipment/assignments/${mode.assignmentId}/return`,
      {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ condition }),
      },
    );
    setPending(false);
    if (!response.ok) {
      const body: unknown = await response.json().catch(() => null);
      setError(messageOf(body, "تعذر الإرجاع"));
      return;
    }
    closeAndRefresh();
  }

  async function openReturn(item: EquipmentItemView) {
    if (!item.heldByUserId) {
      return;
    }
    setError("");
    setAssignmentId("");
    const response = await fetch(
      `/api/equipment/holders/${item.heldByUserId}`,
    );
    const body: unknown = await response.json().catch(() => null);
    if (!response.ok || !body || typeof body !== "object") {
      setError("تعذر تحميل إسناد القطعة");
      return;
    }
    const equipment =
      "equipment" in body && Array.isArray(body.equipment)
        ? body.equipment
        : [];
    const match = equipment.find(
      (row: { itemId?: string; assignmentId?: string }) =>
        row.itemId === item.id,
    ) as { assignmentId?: string } | undefined;
    if (!match?.assignmentId) {
      setError("لا يوجد إسناد مفتوح");
      return;
    }
    setAssignmentId(match.assignmentId);
    setMode({ kind: "return", item, assignmentId: match.assignmentId });
  }

  return (
    <>
      <div className="page-head">
        <div>
          <h1>المعدات</h1>
          <p className="lede">
            لباس وحقيبة وخوذة وغيرها. تُسند لأي كابتن أو منسق وتُسترد عند
            المغادرة.
          </p>
        </div>
        {canManage ? (
          <button
            className="button-primary"
            type="button"
            onClick={() => setMode({ kind: "create-item" })}
          >
            قطعة جديدة
          </button>
        ) : null}
      </div>
      <section className="card table-card">
        <ListFilters
          action="/equipment"
          q={query.q}
          placeholder="رمز القطعة أو النوع"
          fields={[
            {
              name: "availableOnly",
              label: "التوفر",
              value: query.availableOnly,
              options: [
                { value: "", label: "الكل" },
                { value: "1", label: "متاحة فقط" },
              ],
            },
          ]}
        />
        <div className="table-scroll">
          <table className="staff-table">
            <colgroup>
              <col />
              <col />
              <col className="col-status" />
              <col />
              {(canAssign || canReturn) && <col className="col-actions" />}
            </colgroup>
            <thead>
              <tr>
                <th>النوع</th>
                <th>الرمز</th>
                <th>الحالة</th>
                <th>بحوزة</th>
                {canAssign || canReturn ? <th>إجراءات</th> : null}
              </tr>
            </thead>
            <tbody>
              {items.length === 0 ? (
                <tr>
                  <td colSpan={canAssign || canReturn ? 5 : 4}>لا قطع</td>
                </tr>
              ) : (
                items.map((item) => (
                  <tr key={item.id}>
                    <td>{item.typeName}</td>
                    <td>
                      <span className="num">{item.assetCode}</span>
                    </td>
                    <td>{item.condition}</td>
                    <td>{item.heldByName ?? "—"}</td>
                    {canAssign || canReturn ? (
                      <td>
                        <div className="row-actions">
                          {canAssign && !item.heldByUserId && !item.retiredAt ? (
                            <button
                              className="button-quiet"
                              type="button"
                              onClick={() => setMode({ kind: "assign", item })}
                            >
                              إسناد
                            </button>
                          ) : null}
                          {canReturn && item.heldByUserId ? (
                            <button
                              className="button-quiet"
                              type="button"
                              onClick={() => void openReturn(item)}
                            >
                              إرجاع
                            </button>
                          ) : null}
                        </div>
                      </td>
                    ) : null}
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
        <Pager
          action="/equipment"
          page={page}
          query={{
            q: query.q,
            availableOnly: query.availableOnly,
          }}
        />
      </section>

      {mode?.kind === "create-item" ? (
        <Modal title="قطعة جديدة" onClose={() => setMode(null)}>
          <form className="stack" onSubmit={(event) => void createItem(event)}>
            {error ? (
              <p className="field-error" role="alert">
                {error}
              </p>
            ) : null}
            <label className="field">
              النوع
              <select
                value={typeId}
                onChange={(event) => setTypeId(event.target.value)}
                required
              >
                {types.map((type) => (
                  <option key={type.id} value={type.id}>
                    {type.name}
                  </option>
                ))}
              </select>
            </label>
            <label className="field">
              رمز القطعة
              <input
                dir="ltr"
                value={assetCode}
                onChange={(event) => setAssetCode(event.target.value)}
                required
              />
            </label>
            <button
              className="button-primary"
              type="submit"
              disabled={pending || !typeId}
            >
              {pending ? "جاري الحفظ…" : "حفظ"}
            </button>
          </form>
        </Modal>
      ) : null}

      {mode?.kind === "assign" ? (
        <Modal
          title={`إسناد ${mode.item.assetCode}`}
          onClose={() => setMode(null)}
        >
          <form className="stack" onSubmit={(event) => void assign(event)}>
            {error ? (
              <p className="field-error" role="alert">
                {error}
              </p>
            ) : null}
            <label className="field">
              المستلم
              <select
                value={holderUserId}
                onChange={(event) => setHolderUserId(event.target.value)}
                required
              >
                {staff.map((account) => (
                  <option key={account.id} value={account.id}>
                    {account.displayName}
                  </option>
                ))}
              </select>
            </label>
            <button
              className="button-primary"
              type="submit"
              disabled={pending || !holderUserId}
            >
              {pending ? "جاري الإسناد…" : "إسناد"}
            </button>
          </form>
        </Modal>
      ) : null}

      {mode?.kind === "return" ? (
        <Modal
          title={`إرجاع ${mode.item.assetCode}`}
          onClose={() => setMode(null)}
        >
          <form className="stack" onSubmit={(event) => void returnItem(event)}>
            {error ? (
              <p className="field-error" role="alert">
                {error}
              </p>
            ) : null}
            <p className="meta">
              إسناد <span className="num">{assignmentId.slice(0, 8)}</span>
            </p>
            <label className="field">
              الحالة عند الإرجاع
              <select
                value={condition}
                onChange={(event) =>
                  setCondition(
                    event.target.value as (typeof EQUIPMENT_CONDITIONS)[number],
                  )
                }
              >
                {EQUIPMENT_CONDITIONS.map((value) => (
                  <option key={value} value={value}>
                    {value}
                  </option>
                ))}
              </select>
            </label>
            <button className="button-primary" type="submit" disabled={pending}>
              {pending ? "جاري الإرجاع…" : "تأكيد الإرجاع"}
            </button>
          </form>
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
