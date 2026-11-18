import { redirect } from "next/navigation";

interface PlayersRedirectProps {
  params: Promise<{ locale: string; id: string }>;
}

/** The dossier moved to /academy/squad/[id] with the 2026-11-18 IA rework. */
export default async function AcademyPlayerRedirect({ params }: PlayersRedirectProps) {
  const { locale, id } = await params;
  redirect(`/${locale}/academy/squad/${id}`);
}
