import type {
  CaptainDetailView,
  CaptainFineView,
  PageMeta,
  StaffOrderView,
} from "@delivery/shared";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { apiUrl } from "../../../../lib/auth-contract";
import {
  loadList,
  one,
  toQuery,
  type SearchParams,
} from "../../../../lib/list";
import { ACCESS_COOKIE, readUser } from "../../../../lib/session";
import { WorkspaceShell } from "../../../workspace-shell";
import { CaptainFinesBoard } from "./fines-board";

export const dynamic = "force-dynamic";

async function loadDetail(
  access: string,
  captainId: string,
): Promise<CaptainDetailView | null> {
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
    !("profile" in body.detail) ||
    !("stats" in body.detail)
  ) {
    return null;
  }
  return body.detail as CaptainDetailView;
}

async function loadOrders(
  access: string,
  captainId: string,
  page: string,
): Promise<{ orders: StaffOrderView[]; page: PageMeta } | null> {
  const query = new URLSearchParams();
  if (/^\d+$/.test(page) && Number(page) > 1) {
    query.set("page", page);
  }
  const suffix = query.size > 0 ? `?${query.toString()}` : "";
  const response = await fetch(
    `${apiUrl()}/captains/${captainId}/orders${suffix}`,
    {
      headers: { authorization: `Bearer ${access}` },
      cache: "no-store",
    },
  ).catch(() => null);
  if (!response?.ok) {
    return null;
  }
  const body: unknown = await response.json().catch(() => null);
  if (
    !body ||
    typeof body !== "object" ||
    !("orders" in body) ||
    !Array.isArray(body.orders) ||
    !("page" in body) ||
    !body.page ||
    typeof body.page !== "object"
  ) {
    return null;
  }
  return {
    orders: body.orders as StaffOrderView[],
    page: body.page as PageMeta,
  };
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
  const detail =
    canReadProfile && access ? await loadDetail(access, captainId) : null;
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
  const orders =
    canReadProfile && access
      ? await loadOrders(access, captainId, one(query.ordersPage))
      : null;

  return (
    <WorkspaceShell user={user} wide>
      {!canReadProfile || !canReadFines ? (
        <p className="field-error" role="alert">
          ليست لديك صلاحية لهذا الإجراء
        </p>
      ) : detail === null || listed === null ? (
        <p className="meta">تعذر تحميل غرامات الكابتن</p>
      ) : (
        <CaptainFinesBoard
          captain={detail.profile}
          companyCommission={detail.stats.companyCommission}
          fines={listed.items}
          page={listed.page}
          orders={orders}
          finesPage={one(query.page)}
          canFine={canFine}
        />
      )}
    </WorkspaceShell>
  );
}
