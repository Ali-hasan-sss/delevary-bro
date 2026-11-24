import type { CaptainProfileView, OrderListItem } from "@delivery/shared";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { loadList, one, toQuery, type SearchParams } from "../../lib/list";
import { ACCESS_COOKIE, apiUrl, readUser } from "../../lib/session";
import { WorkspaceShell } from "../workspace-shell";
import { OrdersBoard } from "./orders-board";

export const dynamic = "force-dynamic";

const FILTERS = ["status"] as const;

export default async function OrdersPage({
  searchParams,
}: {
  searchParams: Promise<SearchParams>;
}) {
  const params = await searchParams;
  const user = await readUser();
  if (!user) {
    redirect("/api/session/continue?next=/orders");
  }
  const canRead = user.permissions.includes("orders.read.all");
  const access = (await cookies()).get(ACCESS_COOKIE)?.value;
  const listed =
    canRead && access
      ? await loadList<OrderListItem>(
          access,
          `/orders${toQuery(params, FILTERS)}`,
          "orders",
        )
      : null;
  const canAssign = user.permissions.includes("dispatch.assign");
  const captains =
    canAssign && access
      ? await loadList<CaptainProfileView>(
          access,
          "/captains?pageSize=100",
          "captains",
        )
      : null;

  return (
    <WorkspaceShell user={user}>
      {!canRead ? (
        <p className="field-error" role="alert">
          ليست لديك صلاحية لهذا الإجراء
        </p>
      ) : listed === null ? (
        <p className="meta">تعذر تحميل الطلبات</p>
      ) : (
        <OrdersBoard
          orders={listed.items}
          page={listed.page}
          query={{ q: one(params.q), status: one(params.status) }}
          counts={listed.counts}
          socketUrl={apiUrl()}
          canCreate={user.permissions.includes("orders.create")}
          canUpdate={user.permissions.includes("orders.update")}
          canCancel={user.permissions.includes("orders.cancel")}
          canAssign={canAssign}
          canRelease={user.permissions.includes("dispatch.release")}
          captains={(captains?.items ?? [])
            .filter((captain) => captain.claimBlock === null)
            .map((captain) => ({
              id: captain.id,
              displayName: captain.displayName,
            }))}
        />
      )}
    </WorkspaceShell>
  );
}
