import type { CustomerDetail } from "@delivery/shared";
import { cookies } from "next/headers";
import Link from "next/link";
import { redirect } from "next/navigation";
import { apiUrl } from "../../../lib/auth-contract";
import { ACCESS_COOKIE, readUser } from "../../../lib/session";
import { WorkspaceShell } from "../../workspace-shell";
import { CustomerDetailBoard } from "./customer-detail-board";

export const dynamic = "force-dynamic";

export default async function CustomerDetailPage({
  params,
}: {
  params: Promise<{ customerId: string }>;
}) {
  const { customerId } = await params;
  const user = await readUser();
  if (!user) {
    redirect(`/api/session/continue?next=/customers/${customerId}`);
  }
  const canRead = user.permissions.includes("customers.read");
  const canManage = user.permissions.includes("customers.manage");
  const access = (await cookies()).get(ACCESS_COOKIE)?.value;
  let customer: CustomerDetail | null = null;
  if (canRead && access) {
    const response = await fetch(`${apiUrl()}/customers/${customerId}`, {
      headers: { authorization: `Bearer ${access}` },
      cache: "no-store",
    }).catch(() => null);
    if (response?.ok) {
      const body: unknown = await response.json().catch(() => null);
      if (
        body &&
        typeof body === "object" &&
        "customer" in body &&
        body.customer &&
        typeof body.customer === "object"
      ) {
        customer = body.customer as CustomerDetail;
      }
    }
  }

  return (
    <WorkspaceShell user={user}>
      <p className="meta">
        <Link href="/customers">← الزبائن</Link>
      </p>
      {!canRead ? (
        <p className="field-error" role="alert">
          ليست لديك صلاحية عرض الزبائن
        </p>
      ) : !customer ? (
        <p className="field-error" role="alert">
          تعذر تحميل الزبون
        </p>
      ) : (
        <CustomerDetailBoard customer={customer} canManage={canManage} />
      )}
    </WorkspaceShell>
  );
}
