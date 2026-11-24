import type { CustomerListItem } from "@delivery/shared";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { loadList, one, toQuery, type SearchParams } from "../../lib/list";
import { ACCESS_COOKIE, readUser } from "../../lib/session";
import { WorkspaceShell } from "../workspace-shell";
import { CustomersBoard } from "./customers-board";

export const dynamic = "force-dynamic";

const FILTERS = [] as const;

export default async function CustomersPage({
  searchParams,
}: {
  searchParams: Promise<SearchParams>;
}) {
  const params = await searchParams;
  const user = await readUser();
  if (!user) {
    redirect("/api/session/continue?next=/customers");
  }
  const canRead = user.permissions.includes("customers.read");
  const canManage = user.permissions.includes("customers.manage");
  const access = (await cookies()).get(ACCESS_COOKIE)?.value;
  const listed =
    canRead && access
      ? await loadList<CustomerListItem>(
          access,
          `/customers${toQuery(params, FILTERS)}`,
          "customers",
        )
      : null;

  return (
    <WorkspaceShell user={user} wide>
      {!canRead ? (
        <p className="field-error" role="alert">
          ليست لديك صلاحية عرض الزبائن
        </p>
      ) : !listed ? (
        <p className="field-error" role="alert">
          تعذر تحميل الزبائن
        </p>
      ) : (
        <CustomersBoard
          customers={listed.items}
          page={listed.page}
          query={{ q: one(params.q) }}
          canManage={canManage}
        />
      )}
    </WorkspaceShell>
  );
}
