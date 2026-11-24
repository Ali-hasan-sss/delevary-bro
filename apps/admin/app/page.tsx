import { workspaceFor } from "@delivery/shared";
import { redirect } from "next/navigation";
import { destinationFor, readUser } from "../lib/session";
import Link from "next/link";
import { DashIcon } from "./dash-icon";
import { WorkspaceShell } from "./workspace-shell";

type Health =
  | { state: "ok"; time: string }
  | { state: "degraded"; time: string }
  | { state: "unreachable" };

async function readHealth(): Promise<Health> {
  const base = process.env.API_URL ?? "http://localhost:4000";
  try {
    const response = await fetch(`${base}/health`, {
      cache: "no-store",
      signal: AbortSignal.timeout(3000),
    });
    const body: unknown = await response.json();
    const time =
      typeof body === "object" &&
      body !== null &&
      "time" in body &&
      typeof body.time === "string"
        ? body.time
        : "";
    if (response.ok) {
      return { state: "ok", time };
    }
    return { state: "degraded", time };
  } catch {
    return { state: "unreachable" };
  }
}

const copy = {
  ok: {
    className: "status status-ok",
    label: "متصلة",
    detail: "واجهة API وقاعدة البيانات تستجيبان.",
  },
  degraded: {
    className: "status status-warn",
    label: "البيانات غير متصلة",
    detail: "واجهة API تعمل، وقاعدة البيانات لا تستجيب.",
  },
  unreachable: {
    className: "status status-down",
    label: "غير متصلة",
    detail: "تعذر الوصول إلى واجهة API على المنفذ المحلي.",
  },
} as const;

export const dynamic = "force-dynamic";

export default async function HomePage() {
  const user = await readUser();
  if (!user) {
    redirect("/api/session/continue?next=/");
  }
  if (workspaceFor(user.roles) !== "admin") {
    redirect(destinationFor(user));
  }
  const health = await readHealth();
  const status = copy[health.state];
  return (
    <WorkspaceShell user={user}>
      <div className="page-head">
        <div>
          <p className="eyebrow">لوحة التشغيل</p>
          <h1>مرحبًا {user.displayName}</h1>
          <p className="lede">
            الجلسة مؤكدة من الخادم. الطلبات من الشريط الجانبي، والمال في
            مرحلة لاحقة.
          </p>
        </div>
      </div>
      <div className="dash-grid">
        <section className="card dash-card" aria-labelledby="health-title">
          <DashIcon name="pulse" />
          <h2 id="health-title">حالة الخدمة</h2>
          <p className={status.className}>{status.label}</p>
          <p className="meta">{status.detail}</p>
          {health.state !== "unreachable" ? (
            <p className="meta">آخر فحص: {health.time}</p>
          ) : null}
        </section>
        {user.permissions.includes("dispatch.read") ? (
          <section className="card dash-card">
            <DashIcon name="pulse" />
            <h2>توزع الكباتن</h2>
            <p className="meta">مواقع الكباتن تتحدث مباشرة على الخريطة.</p>
            <Link className="text-link" href="/map">
              فتح الخريطة
            </Link>
          </section>
        ) : null}
        {user.permissions.includes("staff.read") ? (
          <section className="card dash-card">
            <DashIcon name="users" />
            <h2>الموظفون</h2>
            <p className="meta">
              إنشاء الحسابات وتعديلها وتعطيلها من صفحة الموظفين.
            </p>
            <Link className="text-link" href="/staff">
              فتح الموظفين
            </Link>
          </section>
        ) : null}
      </div>
    </WorkspaceShell>
  );
}
