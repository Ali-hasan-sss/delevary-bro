import type { StoreView } from "@delivery/shared";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { loadList, one, toQuery, type SearchParams } from "../../lib/list";
import { ACCESS_COOKIE, readUser } from "../../lib/session";
import { WorkspaceShell } from "../workspace-shell";
import { StoresBoard } from "./stores-board";

export const dynamic = "force-dynamic";

const FILTERS = ["kind"] as const;

export default async function StoresPage({
  searchParams,
}: {
  searchParams: Promise<SearchParams>;
}) {
  const params = await searchParams;
  const user = await readUser();
  if (!user) {
    redirect("/api/session/continue?next=/stores");
  }
  const canRead = user.permissions.includes("stores.read");
  const canManage = user.permissions.includes("stores.manage");
  const access = (await cookies()).get(ACCESS_COOKIE)?.value;
  const listed =
    canRead && access
      ? await loadList<StoreView>(
          access,
          `/stores${toQuery(params, FILTERS)}`,
          "stores",
        )
      : null;

  return (
    <WorkspaceShell user={user} wide>
      {!canRead ? (
        <p className="field-error" role="alert">
          ليست لديك صلاحية عرض المحلات والمتاجر
        </p>
      ) : !listed ? (
        <p className="field-error" role="alert">
          تعذر تحميل المحلات والمتاجر
        </p>
      ) : (
        <StoresBoard
          stores={listed.items}
          page={listed.page}
          query={{ q: one(params.q), kind: one(params.kind) }}
          canManage={canManage}
        />
      )}
    </WorkspaceShell>
  );
}
