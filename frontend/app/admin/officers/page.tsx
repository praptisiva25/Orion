import { redirect } from "next/navigation";

export default function OfficersPageRedirect() {
  redirect("/admin/accounts");
}