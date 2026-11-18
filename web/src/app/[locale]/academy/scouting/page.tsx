import { redirect } from "next/navigation";

// The scouting board now lives on the staff page (the scout card calls the
// scout and shows this week candidates). Keep the URL working.
export default async function AcademyScoutingRedirect({
  params,
}: {
  params: Promise<{ locale: string }>;
}) {
  const { locale } = await params;
  redirect("/" + locale + "/academy/staff");
}
