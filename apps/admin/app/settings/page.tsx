import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { ACCESS_COOKIE, apiUrl, readUser } from "../../lib/session";
import { WorkspaceShell } from "../workspace-shell";
import { AppReleasesBoard } from "./app-releases-board";
import { SettingsForm } from "./settings-form";

export const dynamic = "force-dynamic";

type SettingsPayload = {
  commissionPercent: string;
  orderBaseFee: string;
  stopFee: string;
  waitBlockFee: string;
};

async function loadSettings(access: string): Promise<SettingsPayload | null> {
  const response = await fetch(`${apiUrl()}/settings`, {
    headers: { authorization: `Bearer ${access}` },
    cache: "no-store",
  }).catch(() => null);
  if (!response?.ok) {
    return null;
  }
  const body: unknown = await response.json();
  if (
    !body ||
    typeof body !== "object" ||
    !("settings" in body) ||
    !body.settings ||
    typeof body.settings !== "object"
  ) {
    return null;
  }
  const settings = body.settings as Record<string, unknown>;
  if (
    typeof settings.commissionPercent !== "string" ||
    typeof settings.orderBaseFee !== "string" ||
    typeof settings.stopFee !== "string" ||
    typeof settings.waitBlockFee !== "string"
  ) {
    return null;
  }
  return {
    commissionPercent: settings.commissionPercent,
    orderBaseFee: settings.orderBaseFee,
    stopFee: settings.stopFee,
    waitBlockFee: settings.waitBlockFee,
  };
}

export default async function SettingsPage() {
  const user = await readUser();
  if (!user) {
    redirect("/api/session/continue?next=/settings");
  }
  const canRead = user.permissions.includes("settings.read");
  const access = (await cookies()).get(ACCESS_COOKIE)?.value;
  const settings = canRead && access ? await loadSettings(access) : null;

  return (
    <WorkspaceShell user={user}>
      {!canRead ? (
        <p className="field-error" role="alert">
          ليست لديك صلاحية لهذا الإجراء
        </p>
      ) : settings === null ? (
        <p className="meta">تعذر تحميل الإعدادات</p>
      ) : (
        <>
          <SettingsForm
            commissionPercent={settings.commissionPercent}
            orderBaseFee={settings.orderBaseFee}
            stopFee={settings.stopFee}
            waitBlockFee={settings.waitBlockFee}
            canManage={user.permissions.includes("settings.manage")}
          />
          <AppReleasesBoard
            canManage={user.permissions.includes("settings.manage")}
          />
        </>
      )}
    </WorkspaceShell>
  );
}
