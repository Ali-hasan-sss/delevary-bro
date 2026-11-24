import type { CaptainProfileView } from "@delivery/shared";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { apiUrl } from "../../../../lib/auth-contract";
import { ACCESS_COOKIE, readUser } from "../../../../lib/session";
import { WorkspaceShell } from "../../../workspace-shell";
import { CustodyPageBoard } from "./custody-board";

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

export default async function CaptainCustodyPage({
  params,
}: {
  params: Promise<{ captainId: string }>;
}) {
  const { captainId } = await params;
  const user = await readUser();
  if (!user) {
    redirect(`/api/session/continue?next=/captains/${captainId}/custody`);
  }
  const canRead =
    user.permissions.includes("custody.read.all") ||
    user.permissions.includes("custody.issue") ||
    user.permissions.includes("captains.read");
  const access = (await cookies()).get(ACCESS_COOKIE)?.value;
  const captain =
    canRead && access ? await loadCaptain(access, captainId) : null;

  return (
    <WorkspaceShell user={user} wide>
      {!canRead ? (
        <p className="field-error" role="alert">
          ليست لديك صلاحية لهذا الإجراء
        </p>
      ) : captain === null ? (
        <p className="meta">تعذر تحميل ملف الكابتن</p>
      ) : (
        <CustodyPageBoard
          captain={captain}
          canIssue={user.permissions.includes("custody.issue")}
          canReturn={user.permissions.includes("custody.return")}
          canEquipmentAssign={user.permissions.includes("equipment.assign")}
          canEquipmentReturn={user.permissions.includes("equipment.return")}
        />
      )}
    </WorkspaceShell>
  );
}
