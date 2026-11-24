import type {
  CaptainFineView,
  CaptainProfileView,
} from "@delivery/shared";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { apiUrl } from "../../../../../lib/auth-contract";
import { loadList, toQuery, type SearchParams } from "../../../../../lib/list";
import { ACCESS_COOKIE, readUser } from "../../../../../lib/session";
import { WorkspaceShell } from "../../../../workspace-shell";
import { CaptainFinesBoard } from "./fines-board";

export const dynamic = "force-dynamic";

async function loadCaptain(
  access: string,
  captainId: string,
): Promise<CaptainProfileView | null> {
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
    typeof body.detail !== "object" ||
    !("profile" in body.detail)
  ) {
    return null;
  }
  return (body.detail as { profile: CaptainProfileView }).profile;
}

export default async function CaptainFinesPage({
  params,
  searchParams,
}: {
  params: Promise<{ captainId: string }>;
  searchParams: Promise<SearchParams>;
}) {
  const { captainId } = await params;
  const query = await searchParams;
  const user = await readUser();
  if (!user) {
    redirect(`/api/session/continue?next=/captains/${captainId}/fines`);
  }
  const canReadProfile = user.permissions.includes("captains.read");
  const canReadFines = user.permissions.includes("settlements.read.all");
  const canFine = user.permissions.includes("settlements.create");
  const access = (await cookies()).get(ACCESS_COOKIE)?.value;
  const captain =
    canReadProfile && access ? await loadCaptain(access, captainId) : null;
  const listed =
    canReadFines && access
      ? await loadList<CaptainFineView>(
          access,
          `/finance/fines${toQuery(
            { ...query, captainId },
            ["captainId"],
          )}`,
          "fines",
        )
      : null;

  return (
    <WorkspaceShell user={user} wide>
      {!canReadProfile || !canReadFines ? (
        <p className="field-error" role="alert">
          ليست لديك صلاحية لهذا الإجراء
        </p>
      ) : captain === null || listed === null ? (
        <p className="meta">تعذر تحميل غرامات الكابتن</p>
      ) : (
        <CaptainFinesBoard
          captain={captain}
          fines={listed.items}
          page={listed.page}
          canFine={canFine}
        />
      )}
    </WorkspaceShell>
  );
}
