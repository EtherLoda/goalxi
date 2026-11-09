"use client";

import Link from "next/link";
import { useLocale } from "next-intl";
import type { ReactNode } from "react";
import type { MailReference } from "@/lib/api";

/**
 * Matches the server-side reference grammar:
 *   @123                       → PLAYER
 *   #550e8400-e29b-41d4-a716-446655440000 → MATCH
 *
 * The lookbehind keeps e-mail addresses (`foo@123`) and already-linked
 * fragments from being re-tokenised. Keep this in sync with
 * `api/src/api/mail/mail.constants.ts`.
 */
const TOKEN_RE =
  /(?<![\w@#/])(?:@([1-9]\d{0,9})|#([0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}))/g;

interface MailReferenceTextProps {
  body: string;
  references: MailReference[];
}

/** Plain-text message body with @player / #match tokens rendered as links. */
export function MailReferenceText({
  body,
  references,
}: MailReferenceTextProps) {
  const locale = useLocale();
  const byKey = new Map(
    references.map((ref) => [
      `${ref.type}:${ref.type === "MATCH" ? ref.id.toLowerCase() : ref.id}`,
      ref,
    ]),
  );

  const nodes: ReactNode[] = [];
  let lastIndex = 0;

  for (const match of body.matchAll(TOKEN_RE)) {
    const index = match.index ?? 0;
    if (index > lastIndex) {
      nodes.push(body.slice(lastIndex, index));
    }

    const playerId = match[1];
    const matchId = match[2];
    const type = playerId ? "PLAYER" : "MATCH";
    const id = playerId ?? matchId ?? "";
    const ref = byKey.get(
      `${type}:${type === "MATCH" ? id.toLowerCase() : id}`,
    );
    const href =
      type === "PLAYER"
        ? `/${locale}/players/${id}`
        : `/${locale}/matches/${id.toLowerCase()}`;
    const label = ref?.label ?? match[0];

    nodes.push(
      <Link
        key={`${type}-${id}-${index}`}
        href={href}
        className="font-semibold text-primary underline decoration-primary/40 underline-offset-2 transition hover:text-primary/80"
      >
        {label}
      </Link>,
    );
    lastIndex = index + match[0].length;
  }

  if (lastIndex < body.length) {
    nodes.push(body.slice(lastIndex));
  }

  return (
    <span className="whitespace-pre-wrap break-words">
      {nodes.length > 0 ? nodes : body}
    </span>
  );
}
