"use client";

import {
  ROLE_NAMES,
  type CaptainAvailability,
  type CaptainProfileView,
  type PageMeta,
  type RoleKey,
  type StaffAccount,
} from "@delivery/shared";
import { Bell, CaretDown, Plus } from "@phosphor-icons/react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  useEffect,
  useId,
  useRef,
  useState,
  type FormEvent,
} from "react";
import { ListFilters, Pager } from "../list-controls";
import { Modal } from "../modal";

type Mode =
  | { kind: "create" }
  | { kind: "edit"; account: StaffAccount }
  | { kind: "password"; account: StaffAccount }
  | { kind: "deactivate"; account: StaffAccount }
  | { kind: "delete"; account: StaffAccount }
  | { kind: "limit"; captain: CaptainProfileView }
  | { kind: "availability"; captain: CaptainProfileView }
  | { kind: "suspend"; captain: CaptainProfileView }
  | { kind: "resume"; captain: CaptainProfileView };

const roles: RoleKey[] = ["CONTROLLER", "CAPTAIN", "ADMIN"];

const statusLabel: Record<string, string> = {
  ACTIVE: "نشط",
  SUSPENDED: "موقوف",
  DEACTIVATED: "معطّل",
};

export function PeopleBoard({
  accounts,
  captains,
  page,
  query,
  currentUserId,
  canCreate,
  canUpdate,
  canDeactivate,
  canManageCaptains,
  canLimit,
  canCustodyRead,
}: {
  accounts: StaffAccount[];
  captains: CaptainProfileView[];
  page: PageMeta;
  query: { q: string; role: string; status: string };
  currentUserId: string;
  canCreate: boolean;
  canUpdate: boolean;
  canDeactivate: boolean;
  canManageCaptains: boolean;
  canLimit: boolean;
  canCustodyRead: boolean;
}) {
  const router = useRouter();
  const [mode, setMode] = useState<Mode | null>(null);
  const byUserId = new Map(captains.map((row) => [row.userId, row]));

  function closeAndRefresh() {
    setMode(null);
    router.refresh();
  }

  return (
    <>
      <div className="page-head">
        <div>
          <h1>الموظفون والكباتن</h1>
          <p className="lede">
            حسابات التشغيل والعهدة والحد من مكان واحد. إجراءات كل شخص من القائمة
            المنسدلة.
          </p>
        </div>
        {canCreate ? (
          <button
            className="button-primary button-with-icon"
            type="button"
            onClick={() => setMode({ kind: "create" })}
          >
            <Plus size={18} aria-hidden="true" />
            موظف جديد
          </button>
        ) : null}
      </div>
      <section className="card table-card">
        <ListFilters
          action="/staff"
          q={query.q}
          placeholder="الاسم أو الهاتف"
          fields={[
            {
              name: "role",
              label: "الدور",
              value: query.role,
              options: [
                { value: "", label: "كل الأدوار" },
                ...roles.map((role) => ({
                  value: role,
                  label: ROLE_NAMES[role],
                })),
              ],
            },
            {
              name: "status",
              label: "الحالة",
              value: query.status,
              options: [
                { value: "", label: "كل الحالات" },
                { value: "ACTIVE", label: "نشط" },
                { value: "SUSPENDED", label: "موقوف" },
                { value: "DEACTIVATED", label: "معطّل" },
              ],
            },
          ]}
        />
        <div className="table-scroll">
          <table className="staff-table">
            <colgroup>
              <col />
              <col className="col-status" />
              <col className="col-status" />
              <col className="col-metric" />
              <col className="col-actions" />
            </colgroup>
            <thead>
              <tr>
                <th>الموظف</th>
                <th>الدور</th>
                <th>الحالة</th>
                <th>الكابتن</th>
                <th>إجراءات</th>
              </tr>
            </thead>
            <tbody>
              {accounts.length === 0 ? (
                <tr>
                  <td colSpan={5}>لا توجد نتائج</td>
                </tr>
              ) : null}
              {accounts.map((account) => {
                const mine = account.id === currentUserId;
                const captain = byUserId.get(account.id) ?? null;
                return (
                  <tr key={account.id}>
                    <td>
                      <p className="session-name">
                        <Link
                          href={
                            captain
                              ? `/captains/${captain.id}`
                              : `/staff/${account.id}`
                          }
                        >
                          {account.displayName}
                        </Link>
                        {account.pushReady ? (
                          <Bell
                            className="staff-push"
                            size={18}
                            weight="fill"
                            aria-label="يستقبل الإشعارات"
                          />
                        ) : null}
                      </p>
                      <p className="meta">
                        {account.phone ? (
                          <span className="num">{account.phone}</span>
                        ) : (
                          "بلا هاتف"
                        )}
                      </p>
                    </td>
                    <td>
                      {account.roles
                        .map((role) => ROLE_NAMES[role])
                        .join("، ")}
                    </td>
                    <td>{statusLabel[account.status] ?? account.status}</td>
                    <td>
                      {captain ? (
                        <span className="num">
                          {captain.activeOrderCount}/{captain.maxActiveOrders}
                          {" · "}
                          {captain.availability === "AVAILABLE"
                            ? "متاح"
                            : "مغلق"}
                        </span>
                      ) : (
                        "—"
                      )}
                    </td>
                    <td>
                      <ActionsMenu
                        label={`إجراءات ${account.displayName}`}
                        items={[
                          {
                            label: "التفاصيل",
                            onSelect: () => {
                              router.push(
                                captain
                                  ? `/captains/${captain.id}`
                                  : `/staff/${account.id}`,
                              );
                            },
                          },
                          ...(canUpdate
                            ? [
                                {
                                  label: "تعديل الحساب",
                                  onSelect: () =>
                                    setMode({ kind: "edit", account }),
                                },
                              ]
                            : []),
                          ...(canUpdate && !mine
                            ? [
                                {
                                  label: "كلمة المرور",
                                  onSelect: () =>
                                    setMode({ kind: "password", account }),
                                },
                              ]
                            : []),
                          ...(captain && canCustodyRead
                            ? [
                                {
                                  label: "العهدة",
                                  onSelect: () =>
                                    router.push(
                                      `/captains/${captain.id}/custody`,
                                    ),
                                },
                              ]
                            : []),
                          ...(captain && canLimit
                            ? [
                                {
                                  label: "حد الطلبات",
                                  onSelect: () =>
                                    setMode({ kind: "limit", captain }),
                                },
                              ]
                            : []),
                          ...(captain && canManageCaptains
                            ? [
                                {
                                  label: "التوفر",
                                  onSelect: () =>
                                    setMode({
                                      kind: "availability",
                                      captain,
                                    }),
                                },
                              ]
                            : []),
                          ...(captain &&
                          canManageCaptains &&
                          captain.status === "ACTIVE"
                            ? [
                                {
                                  label: "إيقاف الكابتن",
                                  onSelect: () =>
                                    setMode({ kind: "suspend", captain }),
                                },
                              ]
                            : []),
                          ...(captain &&
                          canManageCaptains &&
                          captain.status === "SUSPENDED"
                            ? [
                                {
                                  label: "إعادة الكابتن",
                                  onSelect: () =>
                                    setMode({ kind: "resume", captain }),
                                },
                              ]
                            : []),
                          ...(canDeactivate &&
                          !mine &&
                          account.status === "ACTIVE"
                            ? [
                                {
                                  label: "تعطيل الحساب",
                                  onSelect: () =>
                                    setMode({ kind: "deactivate", account }),
                                },
                              ]
                            : []),
                          ...(canDeactivate && !mine
                            ? [
                                {
                                  label: "حذف الحساب",
                                  danger: true,
                                  onSelect: () =>
                                    setMode({ kind: "delete", account }),
                                },
                              ]
                            : []),
                        ]}
                      />
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        <Pager
          action="/staff"
          page={page}
          query={{ q: query.q, role: query.role, status: query.status }}
        />
      </section>

      {mode?.kind === "create" ? (
        <Modal title="موظف جديد" onClose={() => setMode(null)}>
          <AccountForm
            mode="create"
            onDone={closeAndRefresh}
            onClose={() => setMode(null)}
          />
        </Modal>
      ) : null}
      {mode?.kind === "edit" ? (
        <Modal title="تعديل الموظف" onClose={() => setMode(null)}>
          <AccountForm
            mode="edit"
            account={mode.account}
            onDone={closeAndRefresh}
            onClose={() => setMode(null)}
          />
        </Modal>
      ) : null}
      {mode?.kind === "password" ? (
        <Modal
          title={`كلمة مرور ${mode.account.displayName}`}
          onClose={() => setMode(null)}
        >
          <PasswordResetForm
            account={mode.account}
            onDone={closeAndRefresh}
          />
        </Modal>
      ) : null}
      {mode?.kind === "deactivate" ? (
        <Modal title="تعطيل الحساب" onClose={() => setMode(null)}>
          <ConfirmAction
            text={`سيتعذر على ${mode.account.displayName} تسجيل الدخول، وتُلغى جلساته. أرجع العهدة والمعدات أولًا إن وُجدت.`}
            label="تعطيل"
            pendingLabel="جارٍ التعطيل"
            danger
            onClose={() => setMode(null)}
            action={() =>
              send(`/api/staff/${mode.account.id}/deactivate`, "POST")
            }
            onDone={closeAndRefresh}
          />
        </Modal>
      ) : null}
      {mode?.kind === "delete" ? (
        <Modal title="حذف الحساب" onClose={() => setMode(null)}>
          <ConfirmAction
            text={`حذف ${mode.account.displayName} نهائيًا. إذا كان له سجل تشغيلي فسيُرفض الحذف.`}
            label="حذف"
            pendingLabel="جارٍ الحذف"
            danger
            onClose={() => setMode(null)}
            action={() => send(`/api/staff/${mode.account.id}`, "DELETE")}
            onDone={closeAndRefresh}
          />
        </Modal>
      ) : null}
      {mode?.kind === "limit" ? (
        <LimitForm
          captain={mode.captain}
          onDone={closeAndRefresh}
          onClose={() => setMode(null)}
        />
      ) : null}
      {mode?.kind === "availability" ? (
        <AvailabilityForm
          captain={mode.captain}
          onDone={closeAndRefresh}
          onClose={() => setMode(null)}
        />
      ) : null}
      {mode?.kind === "suspend" || mode?.kind === "resume" ? (
        <CaptainConfirmForm
          captain={mode.captain}
          kind={mode.kind}
          onDone={closeAndRefresh}
          onClose={() => setMode(null)}
        />
      ) : null}
    </>
  );
}

function ActionsMenu({
  label,
  items,
}: {
  label: string;
  items: Array<{ label: string; onSelect: () => void; danger?: boolean }>;
}) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const menuId = useId();

  useEffect(() => {
    if (!open) {
      return;
    }
    function onDoc(event: MouseEvent) {
      if (!rootRef.current?.contains(event.target as Node)) {
        setOpen(false);
      }
    }
    function onKey(event: KeyboardEvent) {
      if (event.key === "Escape") {
        setOpen(false);
      }
    }
    document.addEventListener("mousedown", onDoc);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDoc);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  if (items.length === 0) {
    return <span className="meta">—</span>;
  }

  return (
    <div className="actions-menu" ref={rootRef}>
      <button
        className="button-quiet button-with-icon"
        type="button"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={menuId}
        aria-label={label}
        onClick={() => setOpen((value) => !value)}
      >
        إجراءات
        <CaretDown size={14} aria-hidden="true" />
      </button>
      {open ? (
        <ul className="actions-menu-list" id={menuId} role="menu">
          {items.map((item) => (
            <li key={item.label} role="none">
              <button
                type="button"
                role="menuitem"
                className={
                  item.danger ? "actions-menu-item is-danger" : "actions-menu-item"
                }
                onClick={() => {
                  setOpen(false);
                  item.onSelect();
                }}
              >
                {item.label}
              </button>
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}

function AccountForm({
  mode,
  account,
  onDone,
  onClose,
}: {
  mode: "create" | "edit";
  account?: StaffAccount;
  onDone: () => void;
  onClose: () => void;
}) {
  const [displayName, setDisplayName] = useState(account?.displayName ?? "");
  const [password, setPassword] = useState("");
  const [phone, setPhone] = useState(account?.phone ?? "");
  const [role, setRole] = useState<RoleKey>(account?.roles[0] ?? "CONTROLLER");
  const [limit, setLimit] = useState("3");
  const [error, setError] = useState("");
  const asksForLimit =
    role === "CAPTAIN" &&
    (mode === "create" || !account?.roles.includes("CAPTAIN"));
  const [pending, setPending] = useState(false);

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    if (!displayName.trim() || (mode === "create" && password.length < 8)) {
      setError(
        mode === "create"
          ? "أدخل الاسم الظاهر وكلمة مرور من 8 أحرف على الأقل"
          : "أدخل الاسم الظاهر",
      );
      return;
    }
    if (!phone.trim()) {
      setError("أدخل رقم الهاتف");
      return;
    }
    const maxActiveOrders = Number(limit);
    if (
      asksForLimit &&
      (!Number.isInteger(maxActiveOrders) ||
        maxActiveOrders < 1 ||
        maxActiveOrders > 100)
    ) {
      setError("حد الطلبات النشطة من 1 إلى 100");
      return;
    }
    setPending(true);
    const limitField = asksForLimit ? { maxActiveOrders } : {};
    const result =
      mode === "create"
        ? await send("/api/staff", "POST", {
            displayName,
            password,
            role,
            phone: phone.trim(),
            ...limitField,
          })
        : await send(`/api/staff/${account?.id}`, "PATCH", {
            displayName,
            role,
            phone: phone.trim(),
            ...limitField,
          });
    setPending(false);
    if (!result.ok) {
      setError(result.message);
      return;
    }
    onDone();
  }

  return (
    <form className="stack" onSubmit={onSubmit}>
      <label className="field">
        رقم الهاتف
        <input
          value={phone}
          inputMode="tel"
          autoComplete="tel"
          dir="ltr"
          autoFocus
          onChange={(event) => setPhone(event.target.value)}
        />
      </label>
      <label className="field">
        الاسم الظاهر
        <input
          value={displayName}
          onChange={(event) => setDisplayName(event.target.value)}
        />
      </label>
      {mode === "create" ? (
        <label className="field">
          كلمة المرور
          <input
            type="password"
            value={password}
            autoComplete="new-password"
            onChange={(event) => setPassword(event.target.value)}
          />
        </label>
      ) : null}
      <label className="field">
        الدور
        <select
          value={role}
          onChange={(event) => setRole(event.target.value as RoleKey)}
        >
          {roles.map((item) => (
            <option key={item} value={item}>
              {ROLE_NAMES[item]}
            </option>
          ))}
        </select>
      </label>
      {asksForLimit ? (
        <label className="field">
          حد الطلبات النشطة
          <input
            inputMode="numeric"
            dir="ltr"
            value={limit}
            onChange={(event) => setLimit(event.target.value)}
          />
        </label>
      ) : null}
      {error ? (
        <p className="field-error" role="alert">
          {error}
        </p>
      ) : null}
      <div className="modal-actions">
        <button className="button-quiet" type="button" onClick={onClose}>
          إلغاء
        </button>
        <button className="button-primary" type="submit" disabled={pending}>
          {pending ? "جارٍ الحفظ" : mode === "create" ? "إنشاء الحساب" : "حفظ"}
        </button>
      </div>
    </form>
  );
}

function PasswordResetForm({
  account,
  onDone,
}: {
  account: StaffAccount;
  onDone: () => void;
}) {
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [pending, setPending] = useState(false);

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (password.length < 8) {
      setError("كلمة المرور 8 أحرف على الأقل");
      return;
    }
    setPending(true);
    const result = await send(`/api/staff/${account.id}/password`, "POST", {
      password,
    });
    setPending(false);
    if (!result.ok) {
      setError(result.message);
      return;
    }
    onDone();
  }

  return (
    <form className="stack" onSubmit={onSubmit}>
      <label className="field">
        كلمة المرور الجديدة
        <input
          type="password"
          autoFocus
          autoComplete="new-password"
          value={password}
          onChange={(event) => setPassword(event.target.value)}
        />
      </label>
      {error ? (
        <p className="field-error" role="alert">
          {error}
        </p>
      ) : null}
      <button className="button-primary" type="submit" disabled={pending}>
        {pending ? "جارٍ الحفظ" : "تعيين كلمة المرور"}
      </button>
    </form>
  );
}

function LimitForm({
  captain,
  onDone,
  onClose,
}: {
  captain: CaptainProfileView;
  onDone: () => void;
  onClose: () => void;
}) {
  const [limit, setLimit] = useState(String(captain.maxActiveOrders));
  const [error, setError] = useState("");
  const [pending, setPending] = useState(false);

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const maxActiveOrders = Number(limit);
    if (
      !Number.isInteger(maxActiveOrders) ||
      maxActiveOrders < 1 ||
      maxActiveOrders > 100
    ) {
      setError("الحد عدد من 1 إلى 100");
      return;
    }
    setPending(true);
    const result = await send(`/api/captains/${captain.id}/limit`, "PATCH", {
      maxActiveOrders,
    });
    setPending(false);
    if (!result.ok) {
      setError(result.message);
      return;
    }
    onDone();
  }

  return (
    <Modal title={`حد ${captain.displayName}`} onClose={onClose}>
      <form className="stack" onSubmit={onSubmit}>
        {error ? (
          <p className="field-error" role="alert">
            {error}
          </p>
        ) : null}
        <label className="field">
          أقصى طلبات نشطة
          <input
            value={limit}
            inputMode="numeric"
            dir="ltr"
            onChange={(event) => setLimit(event.target.value)}
          />
        </label>
        <div className="modal-actions">
          <button className="button-quiet" type="button" onClick={onClose}>
            إلغاء
          </button>
          <button className="button-primary" type="submit" disabled={pending}>
            حفظ الحد
          </button>
        </div>
      </form>
    </Modal>
  );
}

function AvailabilityForm({
  captain,
  onDone,
  onClose,
}: {
  captain: CaptainProfileView;
  onDone: () => void;
  onClose: () => void;
}) {
  const [availability, setAvailability] = useState(captain.availability);
  const [notes, setNotes] = useState(captain.notes ?? "");
  const [error, setError] = useState("");
  const [pending, setPending] = useState(false);

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setPending(true);
    const result = await send(`/api/captains/${captain.id}`, "PATCH", {
      availability,
      notes: notes.trim() ? notes.trim() : null,
    });
    setPending(false);
    if (!result.ok) {
      setError(result.message);
      return;
    }
    onDone();
  }

  return (
    <Modal title={`توفر ${captain.displayName}`} onClose={onClose}>
      <form className="stack" onSubmit={onSubmit}>
        {error ? (
          <p className="field-error" role="alert">
            {error}
          </p>
        ) : null}
        <label className="field">
          التوفر
          <select
            value={availability}
            onChange={(event) =>
              setAvailability(event.target.value as CaptainAvailability)
            }
          >
            <option value="AVAILABLE">متاح</option>
            <option value="UNAVAILABLE">غير متاح</option>
          </select>
        </label>
        <label className="field">
          ملاحظة
          <input
            value={notes}
            onChange={(event) => setNotes(event.target.value)}
          />
        </label>
        <div className="modal-actions">
          <button className="button-quiet" type="button" onClick={onClose}>
            إلغاء
          </button>
          <button className="button-primary" type="submit" disabled={pending}>
            حفظ
          </button>
        </div>
      </form>
    </Modal>
  );
}

function CaptainConfirmForm({
  captain,
  kind,
  onDone,
  onClose,
}: {
  captain: CaptainProfileView;
  kind: "suspend" | "resume";
  onDone: () => void;
  onClose: () => void;
}) {
  const [error, setError] = useState("");
  const [pending, setPending] = useState(false);
  const suspending = kind === "suspend";

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setPending(true);
    const result = await send(`/api/captains/${captain.id}/${kind}`, "POST");
    setPending(false);
    if (!result.ok) {
      setError(result.message);
      return;
    }
    onDone();
  }

  return (
    <Modal
      title={suspending ? "إيقاف الكابتن" : "إعادة الكابتن"}
      onClose={onClose}
    >
      <form className="stack" onSubmit={onSubmit}>
        {error ? (
          <p className="field-error" role="alert">
            {error}
          </p>
        ) : null}
        <p>
          {suspending
            ? `إيقاف ${captain.displayName} يلغي جلساته ويمنعه من استلام الطلبات.`
            : `إعادة ${captain.displayName} تبقي التوفر مغلقًا إلى أن يُفتح.`}
        </p>
        <div className="modal-actions">
          <button className="button-quiet" type="button" onClick={onClose}>
            إلغاء
          </button>
          <button className="button-primary" type="submit" disabled={pending}>
            {suspending ? "إيقاف" : "إعادة"}
          </button>
        </div>
      </form>
    </Modal>
  );
}

function ConfirmAction({
  text,
  label,
  pendingLabel,
  danger,
  action,
  onDone,
  onClose,
}: {
  text: string;
  label: string;
  pendingLabel: string;
  danger?: boolean;
  action: () => Promise<{ ok: boolean; message: string }>;
  onDone: () => void;
  onClose: () => void;
}) {
  const [error, setError] = useState("");
  const [pending, setPending] = useState(false);

  async function run() {
    setPending(true);
    const result = await action();
    setPending(false);
    if (!result.ok) {
      setError(result.message);
      return;
    }
    onDone();
  }

  return (
    <div className="stack">
      <p className="lede">{text}</p>
      {error ? (
        <p className="field-error" role="alert">
          {error}
        </p>
      ) : null}
      <div className="modal-actions">
        <button
          className="button-quiet"
          type="button"
          autoFocus
          onClick={onClose}
        >
          إلغاء
        </button>
        <button
          className={danger ? "button-danger" : "button-primary"}
          type="button"
          disabled={pending}
          onClick={() => void run()}
        >
          {pending ? pendingLabel : label}
        </button>
      </div>
    </div>
  );
}

async function send(
  url: string,
  method: string,
  body?: unknown,
): Promise<{ ok: boolean; message: string }> {
  try {
    const response = await fetch(url, {
      method,
      headers: body ? { "content-type": "application/json" } : undefined,
      body: body ? JSON.stringify(body) : undefined,
    });
    if (response.ok) {
      return { ok: true, message: "" };
    }
    return {
      ok: false,
      message: readMessage(await response.json().catch(() => null)),
    };
  } catch {
    return { ok: false, message: "تعذر الاتصال بالخادم" };
  }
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
