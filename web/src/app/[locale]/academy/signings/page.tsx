import { redirect } from "next/navigation";

interface SigningsRedirectProps {
  params: Promise<{ locale: string }>;
}

/** The weekly intake was replaced by scout calls; the page is /academy/scouting. */
export default async function AcademySigningsRedirect({ params }: SigningsRedirectProps) {
  const { locale } = await params;
  redirect(`/${locale}/academy/scouting`);
}
