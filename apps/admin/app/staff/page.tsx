import type { CaptainProfileView, StaffAccount } from "@delivery/shared";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { loadList, one, toQuery, type SearchParams } from "../../lib/list";
import { ACCESS_COOKIE, readUser } from "../../lib/session";
import { WorkspaceShell } from "../workspace-shell";
import { PeopleBoard } from "./people-board";

export const dynamic = "force-dynamic";

const FILTERS = ["role", "status"] as const;

export default async function StaffPage({
  searchParams,
}: {
  searchParams: Promise<SearchParams>;
}) {
  const params = await searchParams;
  const user = await readUser();
  if (!user) {
    redirect("/api/session/continue?next=/staff");
  }
  const canRead =
    user.permissions.includes("staff.read") ||
    user.permissions.includes("captains.read");
  const access = (await cookies()).get(ACCESS_COOKIE)?.value;
  const listed =
    canRead && access && user.permissions.includes("staff.read")
      ? await loadList<StaffAccount>(
          access,
          `/staff${toQuery(params, FILTERS)}`,
          "staff",
        )
      : null;
  const captains =
    canRead && access && user.permissions.includes("captains.read")
      ? await loadList<CaptainProfileView>(
          access,
          "/captains?page=1&pageSize=100",
          "captains",
        )
      : null;
  const captainAccounts: StaffAccount[] =
    listed === null && captains
      ? captains.items.map((captain) => ({
          id: captain.userId,
          username: captain.phone ?? captain.id,
          displayName: captain.displayName,
          phone: captain.phone,
          status: captain.status,
          roles: ["CAPTAIN"],
          pushReady: false,
        }))
      : [];
  const accounts = listed?.items ?? captainAccounts;
  const page = listed?.page ??
    captains?.page ?? {
      page: 1,
      pageSize: 20,
      total: 0,
      pageCount: 1,
    };

  return (
    <WorkspaceShell user={user}>
      {!canRead ? (
        <p className="field-error" role="alert">
          ليست لديك صلاحية لهذا الإجراء
        </p>
      ) : listed === null && captains === null ? (
        <p className="meta">تعذر تحميل الحسابات</p>
      ) : (
        <PeopleBoard
          accounts={accounts}
          captains={captains?.items ?? []}
          page={page}
          query={{
            q: one(params.q),
            role: one(params.role),
            status: one(params.status),
          }}
          currentUserId={user.id}
          canCreate={user.permissions.includes("staff.create")}
          canUpdate={user.permissions.includes("staff.update")}
          canDeactivate={user.permissions.includes("staff.deactivate")}
          canManageCaptains={user.permissions.includes("captains.manage")}
          canLimit={user.permissions.includes("captains.limits.manage")}
          canCustodyRead={
            user.permissions.includes("custody.read.all") ||
            user.permissions.includes("custody.issue")
          }
        />
      )}
    </WorkspaceShell>
  );
}
