import { redirect } from "next/navigation";

export default function DreamNotesIndexPage() {
  redirect("/dashboard?view=dream-notes");
}
