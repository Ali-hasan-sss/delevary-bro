import type { CaptainDetailView } from "@delivery/shared";
import { cookies } from "next/headers";
import Link from "next/link";
import { redirect } from "next/navigation";
import { apiUrl } from "../../../lib/auth-contract";
import { ACCESS_COOKIE, readUser } from "../../../lib/session";
import { RoleAvatar } from "../../role-avatar";
import { WorkspaceShell } from "../../workspace-shell";

export const dynamic = "force-dynamic";

const STATUS_LABEL: Record<string, string> = {
  ACTIVE: "نشط",
  SUSPENDED: "موقوف",
  DEACTIVATED: "معطّل",
};

async function loadDetail(
  access: string,
  captainId: string,
): Promise<CaptainDetailView | null> {
  const response = await fetch(`${apiUrl()}/captains/${captainId}/detail`, {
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
  return body.detail as CaptainDetailView;
}

export default async function CaptainDetailPage({
  params,
}: {
  params: Promise<{ captainId: string }>;
}) {
  const { captainId } = await params;
  const user = await readUser();
  if (!user) {
    redirect(`/api/session/continue?next=/captains/${captainId}`);
  }
  const canRead = user.permissions.includes("captains.read");
  const access = (await cookies()).get(ACCESS_COOKIE)?.value;
  const detail =
    canRead && access ? await loadDetail(access, captainId) : null;
  const canCustody =
    user.permissions.includes("custody.read.all") ||
    user.permissions.includes("custody.issue");
  const canFines =
    user.permissions.includes("settlements.read.all") ||
    user.permissions.includes("settlements.create");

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
                name={detail.profile.displayName}
                roles={["CAPTAIN"]}
                size="xl"
              />
              <div>
                <p className="eyebrow">
                  <Link href="/staff">الموظفون</Link>
                  {" · "}
                  <Link href={`/staff/${detail.profile.userId}`}>الحساب</Link>
                </p>
                <h1>{detail.profile.displayName}</h1>
                <p className="lede person-hero-lede">
                  ملخص التشغيل: العهدة، الطلبات، العمولة، والمعدات بحوزته.
                </p>
                <div className="person-chips">
                  <span className="person-chip role-chip role-chip-CAPTAIN">
                    كابتن
                  </span>
                  <span
                    className={
                      detail.profile.status === "ACTIVE"
                        ? "person-chip is-ok"
                        : "person-chip is-warn"
                    }
                  >
                    {STATUS_LABEL[detail.profile.status] ??
                      detail.profile.status}
                  </span>
                  <span className="person-chip">
                    {detail.profile.availability === "AVAILABLE"
                      ? "متاح"
                      : "مغلق"}
                  </span>
                  <span className="person-chip">
                    نشط{" "}
                    <span className="num">
                      {detail.profile.activeOrderCount}/
                      {detail.profile.maxActiveOrders}
                    </span>
                  </span>
                  {detail.profile.phone ? (
                    <span className="person-chip">
                      <span className="num">{detail.profile.phone}</span>
                    </span>
                  ) : null}
                </div>
                {detail.profile.notes ? (
                  <p className="meta">{detail.profile.notes}</p>
                ) : null}
              </div>
            </div>
            <div className="person-hero-actions">
              {canCustody ? (
                <Link
                  className="button-primary"
                  href={`/captains/${captainId}/custody`}
                >
                  فتح العهدة
                </Link>
              ) : null}
              {canFines ? (
                <Link
                  className="button-quiet"
                  href={`/captains/${captainId}/fines`}
                >
                  الغرامات
                </Link>
              ) : null}
            </div>
          </section>

          <section className="metric-grid" aria-label="مؤشرات التشغيل">
            <article className="metric-card metric-card-accent">
              <p className="metric-label">رصيد العهدة</p>
              <p className="metric-value">
                <span className="num">{detail.custody.balance}</span>
              </p>
              <p className="meta">{detail.custody.currencyCode}</p>
            </article>
            <article className="metric-card">
              <p className="metric-label">مكتمل</p>
              <p className="metric-value">
                <span className="num">{detail.stats.completedCount}</span>
              </p>
            </article>
            <article className="metric-card">
              <p className="metric-label">نشط الآن</p>
              <p className="metric-value">
                <span className="num">{detail.stats.activeCount}</span>
              </p>
            </article>
            <article className="metric-card">
              <p className="metric-label">ملغى</p>
              <p className="metric-value">
                <span className="num">{detail.stats.cancelledCount}</span>
              </p>
            </article>
            <article className="metric-card">
              <p className="metric-label">عمولة الشركة</p>
              <p className="metric-value">
                <span className="num">{detail.stats.companyCommission}</span>
              </p>
            </article>
            <article className="metric-card">
              <p className="metric-label">مستحقات الكابتن</p>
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
              <p className="metric-label">مشتريات</p>
              <p className="metric-value">
                <span className="num">{detail.stats.totalItemsSubtotal}</span>
              </p>
            </article>
          </section>

          <section className="card table-card">
            <div className="section-head">
              <div>
                <h2>المعدات بحوزته</h2>
                <p className="meta">العهدة العينية المسندة حاليًا.</p>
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
