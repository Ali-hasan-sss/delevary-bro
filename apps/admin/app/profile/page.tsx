import type { OwnProfile } from "@delivery/shared";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { apiUrl } from "../../lib/auth-contract";
import { ACCESS_COOKIE, readUser } from "../../lib/session";
import { WorkspaceShell } from "../workspace-shell";
import { ProfileForm } from "./profile-form";

export const dynamic = "force-dynamic";

async function loadProfile(access: string): Promise<OwnProfile | null> {
  const response = await fetch(`${apiUrl()}/auth/profile`, {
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
    !("profile" in body) ||
    !body.profile ||
    typeof body.profile !== "object"
  ) {
    return null;
  }
  const profile = body.profile as Record<string, unknown>;
  if (
    typeof profile.displayName !== "string" ||
    typeof profile.phone !== "string" ||
    typeof profile.username !== "string"
  ) {
    return null;
  }
  return {
    displayName: profile.displayName,
    phone: profile.phone,
    username: profile.username,
  };
}

export default async function ProfilePage() {
  const user = await readUser();
  if (!user) {
    redirect("/api/session/continue?next=/profile");
  }
  const access = (await cookies()).get(ACCESS_COOKIE)?.value;
  const profile = access ? await loadProfile(access) : null;

  return (
    <WorkspaceShell user={user}>
      {profile ? (
        <ProfileForm profile={profile} />
      ) : (
        <p className="meta">تعذر تحميل الملف</p>
      )}
    </WorkspaceShell>
  );
}
