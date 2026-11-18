import { redirect } from "next/navigation";

interface FixturesRedirectProps {
  params: Promise<{ locale: string }>;
}

/** "Fixtures" became the matches page in the 2026-11-18 IA rework. */
export default async function AcademyFixturesRedirect({ params }: FixturesRedirectProps) {
  const { locale } = await params;
  redirect(`/${locale}/academy/matches`);
}
