"use client";

import React from "react";
import { AppIcon } from "@/components/icons/AppIcon";

type ToastLevel = "success" | "error" | "warning" | "info";

interface ToastItem {
  id: number;
  level: ToastLevel;
  title: string;
  message: string;
}

const LEVEL_STYLE: Record<ToastLevel, string> = {
  success: "border-primary/50",
  error: "border-error/60",
  warning: "border-tertiary/60",
  info: "border-outline-variant/50",
};

// `warning` is not in the AppIcon map; `error` covers the amber case too.
const LEVEL_ICON: Record<ToastLevel, "check_circle" | "error" | "info"> = {
  success: "check_circle",
  error: "error",
  warning: "error",
  info: "info",
};

const TOAST_TTL_MS = 4000;

/**
 * Renders the `goalxi:toast` CustomEvents the tactics editor dispatches.
 * Nothing else in the app listens for them (the event used to be a no-op), so
 * every preset save / overwrite / set-default / submit error was silent. The
 * host lives inside the editor instead of in the root layout so a locked or
 * hidden editor cannot leave a toast on screen after navigation.
 */
export function ToastHost() {
  const [items, setItems] = React.useState<ToastItem[]>([]);

  React.useEffect(() => {
    const onToast = (event: Event) => {
      const detail = (event as CustomEvent<Partial<ToastItem>>).detail ?? {};
      const title = detail.title ?? "";
      const message = detail.message ?? "";
      if (!title && !message) return;
      const id = Date.now() + Math.random();
      setItems((prev) => [
        ...prev.slice(-2),
        {
          id,
          level: detail.level ?? "info",
          title,
          message,
        },
      ]);
      window.setTimeout(() => {
        setItems((prev) => prev.filter((item) => item.id !== id));
      }, TOAST_TTL_MS);
    };
    window.addEventListener("goalxi:toast", onToast);
    return () => window.removeEventListener("goalxi:toast", onToast);
  }, []);

  if (items.length === 0) return null;

  return (
    <div
      className="pointer-events-none fixed bottom-6 left-1/2 z-[60] flex w-full max-w-sm -translate-x-1/2 flex-col gap-2 px-4"
      role="status"
      aria-live="polite"
    >
      {items.map((item) => (
        <div
          key={item.id}
          data-testid="tactics-toast"
          className={`glass-panel flex items-start gap-2 rounded-xl border-l-2 px-3 py-2 shadow-lg ${LEVEL_STYLE[item.level]}`}
        >
          <AppIcon
            name={LEVEL_ICON[item.level]}
            className="mt-0.5 shrink-0 text-base text-primary"
          />
          <div className="min-w-0">
            {item.title ? (
              <p className="font-label text-kicker font-bold uppercase tracking-widest text-on-surface">
                {item.title}
              </p>
            ) : null}
            {item.message ? (
              <p className="break-words font-body text-label leading-snug text-on-surface-variant">
                {item.message}
              </p>
            ) : null}
          </div>
        </div>
      ))}
    </div>
  );
}
