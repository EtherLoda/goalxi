import { redirect } from "next/navigation";

/** The academy dashboard was removed on 2026-11-18. The squad page is the
 *  academy landing route, so `/academy` forwards there (to the founding card
 *  when the club has no academy yet). */
export default async function AcademyIndexPage({
  params,
}: {
  params: Promise<{ locale: string }>;
}) {
  const { locale } = await params;
  redirect("/" + locale + "/academy/squad");
}
