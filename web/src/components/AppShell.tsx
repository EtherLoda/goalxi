"use client";

import { Suspense } from "react";
import { useAuth } from "@/contexts/AuthContext";
import Sidebar from "@/components/dashboard/Sidebar";
import GlobalHeader from "@/components/GlobalHeader";
import { usePathname } from "next/navigation";

interface AppShellProps {
  locale: string;
  children: React.ReactNode;
}

// Routes that don't need sidebar/header
const PUBLIC_ROUTES = ["/", "/auth/login", "/auth/register"];

export default function AppShell({ locale, children }: AppShellProps) {
  const { user: _user } = useAuth();
  const pathname = usePathname();

  // Strip locale prefix for public route matching
  const stripLocale = (path: string) => path.replace(`/${locale}`, "") || "/";
  const routeWithoutLocale = stripLocale(pathname);

  // Check if current route is public
  const isPublicRoute = PUBLIC_ROUTES.includes(routeWithoutLocale);

  // Don't show sidebar/header only for public routes (allow anonymous viewing)
  if (isPublicRoute) {
    return <>{children}</>;
  }

  return (
    <>
      <Suspense
        fallback={
          <aside className="fixed left-0 top-0 h-screen w-64 bg-surface-container-low border-r border-white/5 z-40" />
        }
      >
        <Sidebar />
      </Suspense>
      <div className="fixed top-0 left-64 right-0 z-50">
        <Suspense fallback={<div className="h-16 bg-surface/70" />}>
          <GlobalHeader locale={locale} />
        </Suspense>
      </div>
      <main className="pt-16 pl-64">{children}</main>
    </>
  );
}
