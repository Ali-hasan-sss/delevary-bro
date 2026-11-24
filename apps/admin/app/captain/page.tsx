import { workspaceFor } from "@delivery/shared";
import { redirect } from "next/navigation";
import { readUser } from "../../lib/session";
import { WorkspaceShell } from "../workspace-shell";

export const dynamic = "force-dynamic";

export const metadata = {
  title: "جلسة الكابتن",
};

export default async function CaptainPage() {
  const user = await readUser();
  if (!user) {
    redirect("/api/session/continue?next=/captain");
  }
  if (workspaceFor(user.roles) === "admin") {
    redirect("/");
  }
  return (
    <WorkspaceShell user={user}>
      <h1>جلسة الكابتن</h1>
      <p className="lede">
        عمل الكابتن على تطبيق الموبايل. هذه الصفحة تؤكد الجلسة فقط، وشاشات
        الطلبات لم تبدأ.
      </p>
    </WorkspaceShell>
  );
}
