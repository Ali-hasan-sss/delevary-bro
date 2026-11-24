import type { CaptainCommissionDueView } from "@delivery/shared";
import { redirect } from "next/navigation";
import { cookies } from "next/headers";
import { loadList, toQuery, type SearchParams } from "../../lib/list";
import { ACCESS_COOKIE, readUser } from "../../lib/session";
import { WorkspaceShell } from "../workspace-shell";
import { FinanceBoard } from "./finance-board";

export const dynamic = "force-dynamic";

const FILTERS = [] as const;

export default async function FinancePage({
  searchParams,
}: {
  searchParams: Promise<SearchParams>;
}) {
  const params = await searchParams;
  const user = await readUser();
  if (!user) {
    redirect("/api/session/continue?next=/finance");
  }
  const canRead = user.permissions.includes("settlements.read.all");
  const canSettle = user.permissions.includes("settlements.create");
  const access = (await cookies()).get(ACCESS_COOKIE)?.value;
  const listed =
    canRead && access
      ? await loadList<CaptainCommissionDueView>(
          access,
          `/finance/commissions${toQuery(params, FILTERS)}`,
          "captains",
        )
      : null;

  return (
    <WorkspaceShell user={user} wide>
      {!canRead ? (
        <p className="field-error" role="alert">
          ليست لديك صلاحية عرض المالية
        </p>
      ) : !listed ? (
        <p className="field-error" role="alert">
          تعذر تحميل العمولات المترتبة
        </p>
      ) : (
        <FinanceBoard
          captains={listed.items}
          page={listed.page}
          query={{ q: typeof params.q === "string" ? params.q : "" }}
          canSettle={canSettle}
        />
      )}
    </WorkspaceShell>
  );
}
