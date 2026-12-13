import { redirect } from "next/navigation";

// The single-owner first-run page became open sign-up.
export default function SetupPage() {
  redirect("/signup");
}
