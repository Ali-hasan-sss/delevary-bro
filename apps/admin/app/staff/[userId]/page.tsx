import type {
  PageMeta,
  RoleKey,
  StaffDetailView,
  StaffOrderView,
} from "@delivery/shared";
import { ROLE_NAMES } from "@delivery/shared";
import { cookies } from "next/headers";
import Link from "next/link";
import { redirect } from "next/navigation";
import { apiUrl } from "../../../lib/auth-contract";
import { one, type SearchParams } from "../../../lib/list";
import { ACCESS_COOKIE, readUser } from "../../../lib/session";
import { Pager } from "../../list-controls";
import { RoleAvatar } from "../../role-avatar";
import { WorkspaceShell } from "../../workspace-shell";
import { StaffOrdersTable } from "./staff-orders-table";

export const dynamic = "force-dynamic";

const STATUS_LABEL: Record<string, string> = {
  ACTIVE: "نشط",
  SUSPENDED: "موقوف",
  DEACTIVATED: "معطّل",
};

function primaryRole(roles: readonly RoleKey[]): RoleKey {
  if (roles.includes("ADMIN")) {
    return "ADMIN";
  }
  if (roles.includes("CONTROLLER")) {
    return "CONTROLLER";
  }
  if (roles.includes("CAPTAIN")) {
    return "CAPTAIN";
  }
  return "CONTROLLER";
}

async function loadDetail(
  access: string,
  userId: string,
): Promise<StaffDetailView | null> {
  const response = await fetch(`${apiUrl()}/staff/${userId}/detail`, {
    headers: { authorization: `Bearer ${access}` },
    cache: "no-store",
  }).catch(() => null);
  if (!response?.ok) {
    return null;
  }
  const body: unknown = await response.json().catch(() => null);
  if (
    !body ||
    typeof body !== "object" ||
    !("detail" in body) ||
    !body.detail ||
    typeof body.detail !== "object"
  ) {
    return null;
  }
  return body.detail as StaffDetailView;
}

async function loadOrders(
  access: string,
  userId: string,
  page: string,
): Promise<{ orders: StaffOrderView[]; page: PageMeta } | null> {
  const query = new URLSearchParams();
  if (/^\d+$/.test(page) && Number(page) > 1) {
    query.set("page", page);
  }
  const suffix = query.size > 0 ? `?${query.toString()}` : "";
  const response = await fetch(
    `${apiUrl()}/staff/${userId}/orders${suffix}`,
    {
      headers: { authorization: `Bearer ${access}` },
      cache: "no-store",
    },
  ).catch(() => null);
  if (!response?.ok) {
    return null;
  }
  const body: unknown = await response.json().catch(() => null);
  if (
    !body ||
    typeof body !== "object" ||
    !("orders" in body) ||
    !Array.isArray(body.orders) ||
    !("page" in body) ||
    !body.page ||
    typeof body.page !== "object"
  ) {
    return null;
  }
  return {
    orders: body.orders as StaffOrderView[],
    page: body.page as PageMeta,
  };
}

export default async function StaffDetailPage({
  params,
  searchParams,
}: {
  params: Promise<{ userId: string }>;
  searchParams: Promise<SearchParams>;
}) {
  const { userId } = await params;
  const query = await searchParams;
  const user = await readUser();
  if (!user) {
    redirect(`/api/session/continue?next=/staff/${userId}`);
  }
  const canRead = user.permissions.includes("staff.read");
  const access = (await cookies()).get(ACCESS_COOKIE)?.value;
  const detail = canRead && access ? await loadDetail(access, userId) : null;
  const listed =
    canRead && access && detail?.captainId
      ? await loadOrders(access, userId, one(query.page))
      : null;
  const role: RoleKey = detail
    ? primaryRole(detail.account.roles)
    : "CONTROLLER";

  return (
    <WorkspaceShell user={user} wide>
      {!canRead ? (
        <p className="field-error" role="alert">
          ليست لديك صلاحية لهذا الإجراء
        </p>
      ) : detail === null ? (
        <>
          <p className="eyebrow">
            <Link href="/staff">الموظفون</Link>
          </p>
          <p className="meta">تعذر تحميل التفاصيل</p>
        </>
      ) : (
        <div className="stack person-page">
          <section className="person-hero card">
            <div className="person-hero-main">
              <RoleAvatar
                name={detail.account.displayName}
                roles={detail.account.roles}
                size="xl"
              />
              <div>
                <p className="eyebrow">
                  <Link href="/staff">الموظفون</Link>
                </p>
                <h1>{detail.account.displayName}</h1>
                <p className="lede person-hero-lede">
                  ملف تشغيلي واضح: الحساب، المعدات،
                  {detail.captainId ? " والعهدة والطلبات للكابتن." : " والصلاحيات."}
                </p>
                <div className="person-chips">
                  <span className={`person-chip role-chip role-chip-${role}`}>
                    {detail.account.roles
                      .map((item) => ROLE_NAMES[item])
                      .join(" · ")}
                  </span>
                  <span
                    className={
                      detail.account.status === "ACTIVE"
                        ? "person-chip is-ok"
                        : "person-chip is-warn"
                    }
                  >
                    {STATUS_LABEL[detail.account.status] ??
                      detail.account.status}
                  </span>
                  {detail.account.phone ? (
                    <span className="person-chip">
                      <span className="num">{detail.account.phone}</span>
                    </span>
                  ) : null}
                </div>
              </div>
            </div>
            <div className="person-hero-actions">
              {detail.captainId ? (
                <>
                  <Link
                    className="button-primary"
                    href={`/captains/${detail.captainId}/custody`}
                  >
                    العهدة
                  </Link>
                  <Link
                    className="button-quiet"
                    href={`/captains/${detail.captainId}`}
                  >
                    ملف الكابتن
                  </Link>
                </>
              ) : null}
            </div>
          </section>

          {detail.custody && detail.stats ? (
            <section className="metric-grid" aria-label="مؤشرات الكابتن">
              <article className="metric-card metric-card-accent">
                <p className="metric-label">رصيد العهدة</p>
                <p className="metric-value">
                  <span className="num">{detail.custody.balance}</span>
                </p>
                <p className="meta">{detail.custody.currencyCode}</p>
              </article>
              <article className="metric-card">
                <p className="metric-label">طلبات مكتملة</p>
                <p className="metric-value">
                  <span className="num">{detail.stats.completedCount}</span>
                </p>
              </article>
              <article className="metric-card">
                <p className="metric-label">العمولات المترتبة</p>
                <p className="metric-value">
                  <span className="num">{detail.stats.companyCommission}</span>
                </p>
              </article>
              <article className="metric-card">
                <p className="metric-label">مستحقات التوصيل</p>
                <p className="metric-value">
                  <span className="num">{detail.stats.captainEarningsDue}</span>
                </p>
              </article>
              <article className="metric-card">
                <p className="metric-label">إجمالي العملاء</p>
                <p className="metric-value">
                  <span className="num">{detail.stats.totalCustomerAmount}</span>
                </p>
              </article>
              <article className="metric-card">
                <p className="metric-label">أجور التوصيل</p>
                <p className="metric-value">
                  <span className="num">{detail.stats.totalDeliveryFees}</span>
                </p>
              </article>
            </section>
          ) : (
            <section className="card">
              <h2>الحساب</h2>
              <p className="meta">
                هذا الحساب ليس كابتنًا؛ لا توجد عهدة نقد أو إحصاءات طلبات.
              </p>
            </section>
          )}

          {detail.captainId ? (
            <section className="card table-card">
              <div className="section-head">
                <div>
                  <h2>الطلبات</h2>
                  <p className="meta">عمولة كل طلب مسند إلى هذا الكابتن.</p>
                </div>
              </div>
              {listed ? (
                <>
                  <StaffOrdersTable orders={listed.orders} />
                  <Pager
                    action={`/staff/${userId}`}
                    page={listed.page}
                    query={{}}
                  />
                </>
              ) : (
                <p className="meta">تعذر تحميل الطلبات</p>
              )}
            </section>
          ) : null}

          <section className="card table-card">
            <div className="section-head">
              <div>
                <h2>معدات الشركة بحوزته</h2>
                <p className="meta">اللباس والحقيبة وأي عهدة عينية مسندة حاليًا.</p>
              </div>
            </div>
            <div className="table-scroll">
              <table className="staff-table">
                <colgroup>
                  <col />
                  <col />
                  <col className="col-status" />
                  <col className="col-metric" />
                </colgroup>
                <thead>
                  <tr>
                    <th>البند</th>
                    <th>الرمز</th>
                    <th>الحالة</th>
                    <th>تاريخ الإسناد</th>
                  </tr>
                </thead>
                <tbody>
                  {detail.equipment.length === 0 ? (
                    <tr>
                      <td colSpan={4}>لا معدات مسندة</td>
                    </tr>
                  ) : (
                    detail.equipment.map((item) => (
                      <tr key={item.assignmentId}>
                        <td>{item.label}</td>
                        <td>
                          <span className="num">{item.assetCode}</span>
                        </td>
                        <td>{item.condition}</td>
                        <td>
                          <span className="num">
                            {item.assignedAt.slice(0, 10)}
                          </span>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </section>
        </div>
      )}
    </WorkspaceShell>
  );
}
