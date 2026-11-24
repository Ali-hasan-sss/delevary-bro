"use client";

import {
  EQUIPMENT_CONDITIONS,
  type CaptainProfileView,
  type EquipmentCondition,
  type EquipmentHeldView,
} from "@delivery/shared";
import { Plus } from "@phosphor-icons/react";
import Link from "next/link";
import { useEffect, useState, type FormEvent } from "react";
import { Modal } from "../../../modal";
import { RoleAvatar } from "../../../role-avatar";

type CustodyMovement = {
  id: string;
  type: string;
  amount: string;
  note: string | null;
  createdAt: string;
  orderId: string | null;
  reversed: boolean;
  editable: boolean;
};

type CustodyPayload = {
  custody: {
    balance: string;
    openingBalance: string;
    businessDate: string;
    status: string;
    currencyCode?: string;
  } | null;
  movements: CustodyMovement[];
};

type EntryKind =
  | "ISSUE"
  | "RETURN_CASH"
  | "ASSIGN_EQUIPMENT"
  | "RETURN_EQUIPMENT";

const TYPE_LABELS: Record<string, string> = {
  ISSUE: "إصدار نقد",
  PURCHASE: "شراء",
  RETURN: "إرجاع نقد",
  CARRY_FORWARD: "ترحيل",
  REVERSAL: "عكس",
};

const CONDITION_LABELS: Record<EquipmentCondition, string> = {
  GOOD: "جيدة",
  FAIR: "مقبولة",
  DAMAGED: "تالفة",
  LOST: "مفقودة",
  RETIRED: "متقاعدة",
};

export function CustodyPageBoard({
  captain,
  canIssue,
  canReturn,
  canEquipmentAssign,
  canEquipmentReturn,
}: {
  captain: CaptainProfileView;
  canIssue: boolean;
  canReturn: boolean;
  canEquipmentAssign: boolean;
  canEquipmentReturn: boolean;
}) {
  const [detail, setDetail] = useState<CustodyPayload | null>(null);
  const [equipment, setEquipment] = useState<EquipmentHeldView[]>([]);
  const [error, setError] = useState("");
  const [pending, setPending] = useState(false);
  const [amount, setAmount] = useState("");
  const [note, setNote] = useState("");
  const [equipmentLabel, setEquipmentLabel] = useState("");
  const [entryKind, setEntryKind] = useState<EntryKind>("ISSUE");
  const [assignmentId, setAssignmentId] = useState("");
  const [condition, setCondition] = useState<EquipmentCondition>("GOOD");
  const [editing, setEditing] = useState<CustodyMovement | null>(null);
  const [deleting, setDeleting] = useState<CustodyMovement | null>(null);
  const [addOpen, setAddOpen] = useState(false);

  async function reloadCash() {
    const response = await fetch(`/api/custody/captains/${captain.id}`);
    const body: unknown = await response.json().catch(() => null);
    if (!response.ok) {
      setError("تعذر تحميل العهدة النقدية");
      setDetail(null);
      return;
    }
    setDetail(body as CustodyPayload);
  }

  async function reloadEquipment() {
    const response = await fetch(`/api/equipment/holders/${captain.userId}`);
    const body: unknown = await response.json().catch(() => null);
    if (!response.ok) {
      setEquipment([]);
      return;
    }
    if (
      body &&
      typeof body === "object" &&
      "equipment" in body &&
      Array.isArray(body.equipment)
    ) {
      setEquipment(body.equipment as EquipmentHeldView[]);
    } else {
      setEquipment([]);
    }
  }

  async function reload() {
    setError("");
    await Promise.all([reloadCash(), reloadEquipment()]);
  }

  useEffect(() => {
    void reload();
  }, [captain.id, captain.userId]);

  function defaultKind(): EntryKind {
    if (canIssue) {
      return "ISSUE";
    }
    if (canEquipmentAssign) {
      return "ASSIGN_EQUIPMENT";
    }
    if (canReturn) {
      return "RETURN_CASH";
    }
    return "RETURN_EQUIPMENT";
  }

  function openAdd(kind?: EntryKind) {
    const next = kind ?? defaultKind();
    setEntryKind(next);
    setAddOpen(true);
    setEditing(null);
    setDeleting(null);
    setAmount("");
    setNote("");
    setEquipmentLabel("");
    setCondition("GOOD");
    setAssignmentId(equipment[0]?.assignmentId ?? "");
  }

  async function addRow(event: FormEvent) {
    event.preventDefault();
    setPending(true);
    setError("");

    if (entryKind === "ASSIGN_EQUIPMENT") {
      if (!equipmentLabel.trim()) {
        setPending(false);
        setError("اكتب وصف العتاد مثل حقيبة أو لباس");
        return;
      }
      const response = await fetch("/api/equipment/issue-label", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          holderUserId: captain.userId,
          label: equipmentLabel.trim(),
          notes: note.trim() ? note.trim() : null,
        }),
      });
      setPending(false);
      if (!response.ok) {
        setError(readMessage(await response.json().catch(() => null)));
        return;
      }
      setAddOpen(false);
      setEquipmentLabel("");
      setNote("");
      await reload();
      return;
    }

    if (entryKind === "RETURN_EQUIPMENT") {
      if (!assignmentId) {
        setPending(false);
        setError("اختر القطعة المراد إرجاعها");
        return;
      }
      const response = await fetch(
        `/api/equipment/assignments/${assignmentId}/return`,
        {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            condition,
            notes: note.trim() ? note.trim() : null,
          }),
        },
      );
      setPending(false);
      if (!response.ok) {
        setError(readMessage(await response.json().catch(() => null)));
        return;
      }
      setAddOpen(false);
      setNote("");
      await reload();
      return;
    }

    if (!amount.trim()) {
      setPending(false);
      setError("أدخل المبلغ");
      return;
    }
    const path =
      entryKind === "ISSUE"
        ? `/api/custody/captains/${captain.id}/issue`
        : `/api/custody/captains/${captain.id}/return`;
    const response = await fetch(path, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        amount: amount.trim(),
        note: note.trim() ? note.trim() : null,
        idempotencyKey: `custody-page-${entryKind}-${captain.id}-${Date.now()}`,
      }),
    });
    setPending(false);
    if (!response.ok) {
      setError(readMessage(await response.json().catch(() => null)));
      return;
    }
    setAmount("");
    setNote("");
    setAddOpen(false);
    await reload();
  }

  async function saveEdit(event: FormEvent) {
    event.preventDefault();
    if (!editing || !amount.trim()) {
      return;
    }
    setPending(true);
    setError("");
    const response = await fetch(`/api/custody/movements/${editing.id}`, {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        amount: amount.trim(),
        note: note.trim() ? note.trim() : null,
      }),
    });
    setPending(false);
    if (!response.ok) {
      setError(readMessage(await response.json().catch(() => null)));
      return;
    }
    setEditing(null);
    setAmount("");
    setNote("");
    await reload();
  }

  async function confirmDelete() {
    if (!deleting) {
      return;
    }
    setPending(true);
    setError("");
    const response = await fetch(`/api/custody/movements/${deleting.id}`, {
      method: "DELETE",
    });
    setPending(false);
    if (!response.ok) {
      setError(readMessage(await response.json().catch(() => null)));
      return;
    }
    setDeleting(null);
    await reload();
  }

  function returnHeld(item: EquipmentHeldView) {
    setEntryKind("RETURN_EQUIPMENT");
    setAssignmentId(item.assignmentId);
    setCondition(item.condition);
    setNote("");
    setAddOpen(true);
    setEditing(null);
    setDeleting(null);
  }

  const canOpenAdd =
    canIssue || canReturn || canEquipmentAssign || canEquipmentReturn;
  const submitOk =
    entryKind === "ASSIGN_EQUIPMENT"
      ? Boolean(equipmentLabel.trim())
      : entryKind === "RETURN_EQUIPMENT"
        ? Boolean(assignmentId)
        : Boolean(amount.trim());
  const balance = detail?.custody?.balance ?? "0";

  return (
    <div className="stack person-page">
      <section className="person-hero card">
        <div className="person-hero-main">
          <RoleAvatar
            name={captain.displayName}
            roles={["CAPTAIN"]}
            size="xl"
          />
          <div>
            <p className="eyebrow">
              <Link href="/staff">الموظفون</Link>
              {" · "}
              <Link href={`/captains/${captain.id}`}>الملف</Link>
            </p>
            <h1>عهدة {captain.displayName}</h1>
            <p className="lede person-hero-lede">
              أضف نقدًا أو أسند عتادًا (حقيبة، لباس، خوذة). الإرجاع للشركة يكون
              نقدًا أو بإعادة القطعة.
            </p>
            <div className="person-chips">
              <span className="person-chip">
                {captain.phone ? (
                  <span className="num">{captain.phone}</span>
                ) : (
                  "بلا هاتف"
                )}
              </span>
              <span className="person-chip">
                عتاد بحوزته <span className="num">{equipment.length}</span>
              </span>
            </div>
          </div>
        </div>
        {canOpenAdd ? (
          <button
            className="button-primary button-with-icon"
            type="button"
            onClick={() => openAdd()}
          >
            <Plus size={18} aria-hidden="true" />
            بند جديد
          </button>
        ) : null}
      </section>

      <section className="metric-grid" aria-label="ملخص العهدة">
        <article className="metric-card metric-card-accent">
          <p className="metric-label">رصيد نقد</p>
          <p className="metric-value">
            <span className="num">{balance}</span>
          </p>
          <p className="meta">ل.س</p>
        </article>
        <article className="metric-card">
          <p className="metric-label">قطع عتاد بحوزته</p>
          <p className="metric-value">
            <span className="num">{equipment.length}</span>
          </p>
        </article>
        <article className="metric-card">
          <p className="metric-label">يوم العمل</p>
          <p className="metric-value metric-value-sm">
            <span className="num">
              {detail?.custody?.businessDate ?? "—"}
            </span>
          </p>
          <p className="meta">{detail?.custody?.status ?? "لا سجل نقد بعد"}</p>
        </article>
        <article className="metric-card">
          <p className="metric-label">حركات نقد</p>
          <p className="metric-value">
            <span className="num">{detail?.movements.length ?? 0}</span>
          </p>
        </article>
      </section>

      {error ? (
        <p className="field-error" role="alert">
          {error}
        </p>
      ) : null}

      <section className="card table-card">
        <div className="section-head">
          <div>
            <h2>العتاد بحوزته</h2>
            <p className="meta">
              أضف وصفًا نصيًا (حقيبة، لباس، أو أي شيء)، أو أرجع ما بحوزته.
            </p>
          </div>
          <div className="row-actions">
            {canEquipmentAssign ? (
              <button
                className="button-primary"
                type="button"
                onClick={() => openAdd("ASSIGN_EQUIPMENT")}
              >
                إسناد عتاد
              </button>
            ) : null}
            {canEquipmentReturn && equipment.length > 0 ? (
              <button
                className="button-quiet"
                type="button"
                onClick={() => openAdd("RETURN_EQUIPMENT")}
              >
                إرجاع عتاد
              </button>
            ) : null}
          </div>
        </div>
        <div className="table-scroll">
          <table className="staff-table">
            <colgroup>
              <col />
              <col />
              <col className="col-status" />
              <col className="col-metric" />
              <col className="col-actions" />
            </colgroup>
            <thead>
              <tr>
                <th>البند</th>
                <th>الرمز</th>
                <th>الحالة</th>
                <th>تاريخ الإسناد</th>
                <th>إجراءات</th>
              </tr>
            </thead>
            <tbody>
              {equipment.length === 0 ? (
                <tr>
                  <td colSpan={5}>
                    لا عتاد مسند — اكتب وصفًا في «إسناد عتاد» مثل حقيبة أو لباس
                  </td>
                </tr>
              ) : (
                equipment.map((item) => (
                  <tr key={item.assignmentId}>
                    <td>{item.label}</td>
                    <td>
                      <span className="num">{item.assetCode}</span>
                    </td>
                    <td>{CONDITION_LABELS[item.condition]}</td>
                    <td>
                      <span className="num">
                        {item.assignedAt.slice(0, 10)}
                      </span>
                    </td>
                    <td>
                      {canEquipmentReturn ? (
                        <button
                          className="button-quiet"
                          type="button"
                          onClick={() => returnHeld(item)}
                        >
                          إرجاع للشركة
                        </button>
                      ) : (
                        <span className="meta">—</span>
                      )}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </section>

      <section className="card table-card">
        <div className="section-head">
          <div>
            <h2>سجل العهدة النقدية</h2>
            <p className="meta">
              إصدار وتعزيز النقد، وإرجاع مبالغ للشركة. الشراء والترحيل للقراءة.
            </p>
          </div>
        </div>
        <div className="table-scroll">
          <table className="staff-table">
            <colgroup>
              <col className="col-metric" />
              <col className="col-status" />
              <col className="col-metric" />
              <col />
              <col className="col-actions" />
            </colgroup>
            <thead>
              <tr>
                <th>التاريخ</th>
                <th>النوع</th>
                <th>المبلغ</th>
                <th>ملاحظة</th>
                <th>إجراءات</th>
              </tr>
            </thead>
            <tbody>
              {!detail ? (
                <tr>
                  <td colSpan={5}>جاري التحميل…</td>
                </tr>
              ) : detail.movements.length === 0 ? (
                <tr>
                  <td colSpan={5}>لا بنود نقد بعد</td>
                </tr>
              ) : (
                detail.movements.map((movement) => (
                  <tr
                    key={movement.id}
                    className={movement.reversed ? "is-muted-row" : undefined}
                  >
                    <td>
                      <span className="num">
                        {movement.createdAt.slice(0, 16).replace("T", " ")}
                      </span>
                    </td>
                    <td>
                      <span className={`move-pill move-${movement.type}`}>
                        {TYPE_LABELS[movement.type] ?? movement.type}
                      </span>
                    </td>
                    <td>
                      <span className="num">{movement.amount}</span>
                    </td>
                    <td>
                      {movement.note ??
                        (movement.orderId ? (
                          <span className="num">
                            {movement.orderId.slice(0, 8)}
                          </span>
                        ) : (
                          "—"
                        ))}
                      {movement.reversed ? (
                        <span className="meta"> · محذوف</span>
                      ) : null}
                    </td>
                    <td>
                      {movement.editable && (canIssue || canReturn) ? (
                        <div className="row-actions">
                          <button
                            className="button-quiet"
                            type="button"
                            onClick={() => {
                              setEditing(movement);
                              setDeleting(null);
                              setAddOpen(false);
                              setAmount(movement.amount);
                              setNote(movement.note ?? "");
                            }}
                          >
                            تعديل
                          </button>
                          <button
                            className="button-quiet"
                            type="button"
                            onClick={() => {
                              setDeleting(movement);
                              setEditing(null);
                              setAddOpen(false);
                            }}
                          >
                            حذف
                          </button>
                        </div>
                      ) : (
                        <span className="meta">—</span>
                      )}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </section>

      {addOpen ? (
        <Modal title="بند عهدة جديد" onClose={() => setAddOpen(false)}>
          <form className="stack" onSubmit={(event) => void addRow(event)}>
            <label className="field">
              نوع البند
              <select
                value={entryKind}
                onChange={(event) => {
                  const next = event.target.value as EntryKind;
                  setEntryKind(next);
                  if (next === "RETURN_EQUIPMENT" && !assignmentId) {
                    setAssignmentId(equipment[0]?.assignmentId ?? "");
                  }
                }}
              >
                {canIssue ? <option value="ISSUE">تعزيز نقد</option> : null}
                {canEquipmentAssign ? (
                  <option value="ASSIGN_EQUIPMENT">إسناد عتاد (نص)</option>
                ) : null}
                {canReturn ? (
                  <option value="RETURN_CASH">إرجاع نقد للشركة</option>
                ) : null}
                {canEquipmentReturn ? (
                  <option value="RETURN_EQUIPMENT">إرجاع عتاد للشركة</option>
                ) : null}
              </select>
            </label>

            {entryKind === "ASSIGN_EQUIPMENT" ? (
              <label className="field">
                وصف العتاد
                <input
                  value={equipmentLabel}
                  onChange={(event) => setEquipmentLabel(event.target.value)}
                  placeholder="مثال: حقيبة، لباس، خوذة…"
                  required
                  autoFocus
                  maxLength={80}
                />
              </label>
            ) : null}

            {entryKind === "RETURN_EQUIPMENT" ? (
              <>
                <label className="field">
                  القطعة بحوزته
                  <select
                    value={assignmentId}
                    onChange={(event) => setAssignmentId(event.target.value)}
                    required
                  >
                    {equipment.length === 0 ? (
                      <option value="">لا عتاد بحوزته</option>
                    ) : (
                      equipment.map((item) => (
                        <option
                          key={item.assignmentId}
                          value={item.assignmentId}
                        >
                          {item.label}
                        </option>
                      ))
                    )}
                  </select>
                </label>
                <label className="field">
                  الحالة عند الإرجاع
                  <select
                    value={condition}
                    onChange={(event) =>
                      setCondition(event.target.value as EquipmentCondition)
                    }
                  >
                    {EQUIPMENT_CONDITIONS.map((value) => (
                      <option key={value} value={value}>
                        {CONDITION_LABELS[value]}
                      </option>
                    ))}
                  </select>
                </label>
              </>
            ) : null}

            {entryKind === "ISSUE" || entryKind === "RETURN_CASH" ? (
              <label className="field">
                المبلغ
                <input
                  dir="ltr"
                  inputMode="numeric"
                  value={amount}
                  onChange={(event) => setAmount(event.target.value)}
                  required
                  autoFocus
                />
              </label>
            ) : null}

            <label className="field">
              ملاحظة
              <input
                value={note}
                onChange={(event) => setNote(event.target.value)}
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
                disabled={
                  pending ||
                  !submitOk ||
                  (entryKind === "RETURN_EQUIPMENT" && equipment.length === 0)
                }
              >
                {entryKind === "ASSIGN_EQUIPMENT"
                  ? "إسناد"
                  : entryKind === "RETURN_EQUIPMENT"
                    ? "إرجاع العتاد"
                    : "حفظ"}
              </button>
            </div>
          </form>
        </Modal>
      ) : null}

      {editing ? (
        <Modal
          title={`تعديل ${TYPE_LABELS[editing.type] ?? editing.type}`}
          onClose={() => setEditing(null)}
        >
          <form className="stack" onSubmit={(event) => void saveEdit(event)}>
            <label className="field">
              المبلغ
              <input
                dir="ltr"
                inputMode="numeric"
                value={amount}
                onChange={(event) => setAmount(event.target.value)}
                required
                autoFocus
              />
            </label>
            <label className="field">
              ملاحظة
              <input
                value={note}
                onChange={(event) => setNote(event.target.value)}
              />
            </label>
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
                disabled={pending || !amount.trim()}
              >
                حفظ
              </button>
            </div>
          </form>
        </Modal>
      ) : null}

      {deleting ? (
        <Modal title="حذف بند نقدي" onClose={() => setDeleting(null)}>
          <div className="stack">
            <p>
              حذف بند {TYPE_LABELS[deleting.type]} بمبلغ{" "}
              <span className="num">{deleting.amount}</span>؟ يتم العكس محاسبيًا
              دون مسح السجل الأصلي.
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
                onClick={() => void confirmDelete()}
              >
                تأكيد الحذف
              </button>
            </div>
          </div>
        </Modal>
      ) : null}
    </div>
  );
}

function readMessage(body: unknown): string {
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
  return "تعذر حفظ التغيير";
}
