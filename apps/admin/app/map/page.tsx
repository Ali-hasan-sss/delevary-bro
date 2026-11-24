import { redirect } from "next/navigation";
import { apiUrl, readUser } from "../../lib/session";
import { WorkspaceShell } from "../workspace-shell";
import { CaptainMapBoard } from "./captain-map";

export const dynamic = "force-dynamic";

export default async function MapPage() {
  const user = await readUser();
  if (!user) {
    redirect("/api/session/continue?next=/map");
  }
  const canRead = user.permissions.includes("dispatch.read");
  return (
    <WorkspaceShell user={user} wide>
      <h1>توزع السائقين</h1>
      {canRead ? (
        <CaptainMapBoard socketUrl={apiUrl()} />
      ) : (
        <p className="field-error" role="alert">
          ليست لديك صلاحية لهذا الإجراء
        </p>
      )}
    </WorkspaceShell>
  );
}
