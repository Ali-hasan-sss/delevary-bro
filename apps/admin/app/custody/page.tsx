import { redirect } from "next/navigation";

export default function CustodyRedirectPage() {
  redirect("/staff?role=CAPTAIN");
}
