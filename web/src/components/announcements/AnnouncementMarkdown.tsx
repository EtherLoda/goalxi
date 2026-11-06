"use client";

import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";

/**
 * Announcement bodies are authored in Markdown and rendered here.
 *
 * react-markdown builds React elements instead of setting `innerHTML`,
 * so a stray `<script>` in the source renders as text — the archive has
 * no sanitiser to keep in sync. Styling is mapped by hand (no
 * typography plugin in this repo) so headings and lists match the
 * app's type scale instead of the browser defaults.
 */
export function AnnouncementMarkdown({ content }: { content: string }) {
  return (
    <div className="font-body text-sm leading-relaxed text-on-surface-variant">
      <ReactMarkdown
        remarkPlugins={[remarkGfm]}
        components={{
          h1: ({ children }) => (
            <h2 className="mt-8 mb-3 font-headline text-xl font-black text-on-surface first:mt-0">
              {children}
            </h2>
          ),
          h2: ({ children }) => (
            <h3 className="mt-8 mb-2 font-headline text-lg font-black text-on-surface first:mt-0">
              {children}
            </h3>
          ),
          h3: ({ children }) => (
            <h4 className="mt-6 mb-2 font-headline text-sm font-black uppercase tracking-[0.14em] text-primary first:mt-0">
              {children}
            </h4>
          ),
          p: ({ children }) => <p className="my-3">{children}</p>,
          strong: ({ children }) => (
            <strong className="font-bold text-on-surface">{children}</strong>
          ),
          em: ({ children }) => <em className="italic">{children}</em>,
          a: ({ children, href }) => (
            <a
              href={href}
              target="_blank"
              rel="noreferrer"
              className="text-primary underline decoration-primary/40 underline-offset-2 hover:decoration-primary"
            >
              {children}
            </a>
          ),
          ul: ({ children }) => (
            <ul className="my-3 list-disc space-y-1 pl-5">{children}</ul>
          ),
          ol: ({ children }) => (
            <ol className="my-3 list-decimal space-y-1 pl-5">{children}</ol>
          ),
          li: ({ children }) => <li className="marker:text-primary/60">{children}</li>,
          blockquote: ({ children }) => (
            <blockquote className="my-4 border-l-2 border-primary/40 pl-4 text-on-surface-variant/80 italic">
              {children}
            </blockquote>
          ),
          code: ({ children }) => (
            <code className="rounded bg-white/5 px-1.5 py-0.5 font-mono text-[12px] text-on-surface">
              {children}
            </code>
          ),
          pre: ({ children }) => (
            <pre className="my-4 overflow-x-auto rounded-xl border border-white/5 bg-black/30 p-4 text-[12px]">
              {children}
            </pre>
          ),
          hr: () => <hr className="my-6 border-white/5" />,
          table: ({ children }) => (
            <div className="my-4 overflow-x-auto">
              <table className="w-full text-left text-xs">{children}</table>
            </div>
          ),
          th: ({ children }) => (
            <th className="border-b border-white/10 px-2 py-2 font-label text-[10px] uppercase tracking-widest text-on-surface-variant">
              {children}
            </th>
          ),
          td: ({ children }) => (
            <td className="border-b border-white/5 px-2 py-2">{children}</td>
          ),
          img: ({ src, alt }) => (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={typeof src === "string" ? src : undefined}
              alt={alt ?? ""}
              className="my-4 w-full rounded-xl border border-white/5"
            />
          ),
        }}
      >
        {content}
      </ReactMarkdown>
    </div>
  );
}
