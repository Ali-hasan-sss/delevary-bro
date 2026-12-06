import { workspaceFor } from "@delivery/shared";
import { cookies } from "next/headers";
import Link from "next/link";
import { redirect } from "next/navigation";
import { ACCESS_COOKIE } from "../lib/auth-contract";
import { destinationFor, readUser } from "../lib/session";
import { RevenueWeekChart, type RevenueDay } from "./revenue-chart";
import { WorkspaceShell } from "./workspace-shell";

type DashboardStats = {
  revenueToday: string;
  commissionToday: string;
  finesToday: string;
  completedOrdersToday: number;
  revenueMonth: string;
  commissionMonth: string;
  finesMonth: string;
  completedOrdersMonth: number;
  dueCommission: string;
  fineAmount: string;
  activeCaptains: number;
  totalCaptains: number;
  activeOrders: number;
  revenueWeek: RevenueDay[];
};

async function readStats(token: string): Promise<DashboardStats | null> {
  const base = process.env.API_URL ?? "http://localhost:4000";
  try {
    const response = await fetch(`${base}/finance/dashboard`, {
      cache: "no-store",
      headers: { authorization: `Bearer ${token}` },
      signal: AbortSignal.timeout(5000),
    });
    if (!response.ok) {
      return null;
    }
    const body: unknown = await response.json();
    if (
      typeof body !== "object" ||
      body === null ||
      !("stats" in body) ||
      typeof body.stats !== "object" ||
      body.stats === null
    ) {
      return null;
    }
    return body.stats as DashboardStats;
  } catch {
    return null;
  }
}

function money(value: string): string {
  const amount = Number(value);
  if (!Number.isFinite(amount)) {
    return "0 ل.س";
  }
  return `${new Intl.NumberFormat("ar-SY", { maximumFractionDigits: 0 }).format(amount)} ل.س`;
}

export const dynamic = "force-dynamic";

export default async function HomePage() {
  const user = await readUser();
  if (!user) {
    redirect("/api/session/continue?next=/");
  }
  if (workspaceFor(user.roles) !== "admin") {
    redirect(destinationFor(user));
  }
  const token = (await cookies()).get(ACCESS_COOKIE)?.value ?? "";
  const stats = token ? await readStats(token) : null;
  const hour = Number(
    new Intl.DateTimeFormat("en-GB", {
      timeZone: "Asia/Damascus",
      hour: "numeric",
      hourCycle: "h23",
    }).format(new Date()),
  );
  const greeting = hour < 12 ? "صباح الخير" : "مساء الخير";
  const actions = [
    user.permissions.includes("orders.read.all")
      ? { href: "/orders", label: "الطلبات", hint: "المتابعة والإسناد" }
      : null,
    user.permissions.includes("dispatch.read")
      ? { href: "/map", label: "الخريطة", hint: "توزع الكباتن" }
      : null,
    user.permissions.includes("staff.read")
      ? { href: "/staff", label: "الموظفون", hint: "الحسابات والعهدة" }
      : null,
    user.permissions.includes("settlements.read.all")
      ? { href: "/finance", label: "المالية", hint: "العمولات والغرامات" }
      : null,
    user.permissions.includes("settings.read")
      ? { href: "/settings", label: "الإعدادات", hint: "الأجور والعمولة" }
      : null,
  ].filter((item): item is { href: string; label: string; hint: string } =>
    Boolean(item),
  );

  return (
    <WorkspaceShell user={user} wide>
      <section className="dashboard-welcome">
        <div>
          <p className="dashboard-welcome__eyebrow">لوحة التشغيل</p>
          <h2>
            {greeting}، {user.displayName}
          </h2>
          <p>إيرادات الشركة وعمولاتها وغراماتها بتوقيت دمشق.</p>
        </div>
      </section>
      {stats ? (
        <>
          <section className="dashboard-kpi-grid" aria-label="إحصائيات اليوم">
            <article className="card dashboard-kpi dashboard-kpi--accent">
              <p className="dashboard-kpi__label">إيرادات اليوم</p>
              <p className="dashboard-kpi__value">
                <span className="num">{money(stats.revenueToday)}</span>
              </p>
              <p className="dashboard-kpi__diff">
                عمولات {money(stats.commissionToday)} · غرامات {money(stats.finesToday)}
              </p>
            </article>
            <article className="card dashboard-kpi">
              <p className="dashboard-kpi__label">إيرادات الشهر</p>
              <p className="dashboard-kpi__value">
                <span className="num">{money(stats.revenueMonth)}</span>
              </p>
              <p className="dashboard-kpi__diff">
                <span className="num">{stats.completedOrdersMonth}</span> طلب مكتمل
              </p>
            </article>
            <article className="card dashboard-kpi">
              <p className="dashboard-kpi__label">عمولات غير مسددة</p>
              <p className="dashboard-kpi__value">
                <span className="num">{money(stats.dueCommission)}</span>
              </p>
              <p className="dashboard-kpi__diff">تشمل الغرامات غير المسددة</p>
            </article>
            <article className="card dashboard-kpi">
              <p className="dashboard-kpi__label">مجموع الغرامات</p>
              <p className="dashboard-kpi__value">
                <span className="num">{money(stats.fineAmount)}</span>
              </p>
              <p className="dashboard-kpi__diff">كل الغرامات المسجلة</p>
            </article>
            <article className="card dashboard-kpi">
              <p className="dashboard-kpi__label">الكباتن المتاحون</p>
              <p className="dashboard-kpi__value">
                <span className="num">
                  {stats.activeCaptains}/{stats.totalCaptains}
                </span>
              </p>
              <p className="dashboard-kpi__diff">من الكباتن النشطين</p>
            </article>
            <article className="card dashboard-kpi">
              <p className="dashboard-kpi__label">الطلبات النشطة</p>
              <p className="dashboard-kpi__value">
                <span className="num">{stats.activeOrders}</span>
              </p>
              <p className="dashboard-kpi__diff">
                <span className="num">{stats.completedOrdersToday}</span> مكتمل اليوم
              </p>
            </article>
          </section>
          <RevenueWeekChart days={stats.revenueWeek} />
        </>
      ) : (
        <section className="card">
          <h2>تعذر تحميل الإحصائيات</h2>
          <p className="meta">تأكد أن واجهة API تعمل ثم أعد فتح الصفحة.</p>
        </section>
      )}
      <section className="dashboard-actions" aria-label="اختصارات">
        {actions.map((action) => (
          <Link key={action.href} className="card dashboard-action" href={action.href}>
            <strong>{action.label}</strong>
            <span>{action.hint}</span>
          </Link>
        ))}
      </section>
    </WorkspaceShell>
  );
}
