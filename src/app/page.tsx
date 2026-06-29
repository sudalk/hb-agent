import { redirect } from "next/navigation";
import { getSession } from "@/lib/auth/session";

// Default landing page: redirect to dashboard (if logged in) or login.
export default async function HomePage() {
  const user = await getSession();
  if (user) {
    redirect("/dashboard");
  } else {
    redirect("/login");
  }
}
