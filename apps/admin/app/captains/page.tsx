import { redirect } from "next/navigation";

export default function CaptainsRedirectPage() {
  redirect("/staff?role=CAPTAIN");
}
