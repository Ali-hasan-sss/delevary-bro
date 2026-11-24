import type {
  EquipmentItemView,
  EquipmentTypeView,
  StaffAccount,
} from "@delivery/shared";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { loadList, one, toQuery, type SearchParams } from "../../lib/list";
import { apiUrl } from "../../lib/auth-contract";
import { ACCESS_COOKIE, readUser } from "../../lib/session";
import { WorkspaceShell } from "../workspace-shell";
import { EquipmentBoard } from "./equipment-board";

export const dynamic = "force-dynamic";

const FILTERS = ["availableOnly"] as const;

async function loadTypes(access: string): Promise<EquipmentTypeView[]> {
  const response = await fetch(`${apiUrl()}/equipment/types`, {
    headers: { authorization: `Bearer ${access}` },
    cache: "no-store",
  }).catch(() => null);
  if (!response?.ok) {
    return [];
  }
  const body: unknown = await response.json().catch(() => null);
  if (
    !body ||
    typeof body !== "object" ||
    !("types" in body) ||
    !Array.isArray(body.types)
  ) {
    return [];
  }
  return body.types as EquipmentTypeView[];
}

export default async function EquipmentPage({
  searchParams,
}: {
  searchParams: Promise<SearchParams>;
}) {
  const params = await searchParams;
  const user = await readUser();
  if (!user) {
    redirect("/api/session/continue?next=/equipment");
  }
  const canRead = user.permissions.includes("equipment.read");
  const access = (await cookies()).get(ACCESS_COOKIE)?.value;
  const listed =
    canRead && access
      ? await loadList<EquipmentItemView>(
          access,
          `/equipment/items${toQuery(params, FILTERS)}`,
          "items",
        )
      : null;
  const types = canRead && access ? await loadTypes(access) : [];
  const staffListed =
    canRead && access
      ? await loadList<StaffAccount>(
          access,
          "/staff?pageSize=100&status=ACTIVE",
          "staff",
        )
      : null;

  return (
    <WorkspaceShell user={user}>
      {!canRead ? (
        <p className="field-error" role="alert">
          ليست لديك صلاحية لهذا الإجراء
        </p>
      ) : listed === null ? (
        <p className="meta">تعذر تحميل المعدات</p>
      ) : (
        <EquipmentBoard
          items={listed.items}
          types={types}
          staff={staffListed?.items ?? []}
          page={listed.page}
          query={{
            q: one(params.q),
            availableOnly: one(params.availableOnly),
          }}
          canManage={user.permissions.includes("equipment.manage")}
          canAssign={user.permissions.includes("equipment.assign")}
          canReturn={user.permissions.includes("equipment.return")}
        />
      )}
    </WorkspaceShell>
  );
}
