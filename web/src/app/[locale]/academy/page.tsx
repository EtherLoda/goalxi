import { redirect } from "next/navigation";

/** `/academy` lands on the overview (2026-11-23). The overview renders the
 *  founding card itself when the club has no academy yet. */
export default async function AcademyIndexPage({
  params,
}: {
  params: Promise<{ locale: string }>;
}) {
  const { locale } = await params;
  redirect("/" + locale + "/academy/overview");
}
