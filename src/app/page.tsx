import { redirect } from "next/navigation";

// The Home dashboard (/home) is the landing screen - everything else is
// reachable from the nav bar.
export default function Home() {
  redirect("/home");
}
