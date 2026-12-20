import Link from "next/link";
import type { ReactNode } from "react";

export type LegalBlock =
  | { type: "p"; text: string }
  | { type: "list"; items: string[]; ordered?: boolean }
  | { type: "subheading"; text: string };

export type LegalSection = {
  heading: string;
  blocks: LegalBlock[];
};

type LegalDocumentProps = {
  eyebrow: string;
  title: string;
  version: string;
  effectiveLabel: string;
  intro: string;
  sections: LegalSection[];
  crossLink: { label: string; href: string };
};

const INLINE_LINK_PATTERN = /\[([^\]]+)\]\(([^)]+)\)/g;

function renderInline(text: string): ReactNode[] {
  const parts: ReactNode[] = [];
  let lastIndex = 0;
  let match: RegExpExecArray | null;
  INLINE_LINK_PATTERN.lastIndex = 0;
  while ((match = INLINE_LINK_PATTERN.exec(text)) !== null) {
    if (match.index > lastIndex) {
      parts.push(text.slice(lastIndex, match.index));
    }
    const label = match[1];
    const href = match[2];
    if (href.startsWith("/")) {
      parts.push(
        <Link
          key={`${match.index}-${href}`}
          href={href}
          className="font-semibold text-primary-text underline underline-offset-2 hover:text-primary-text-hover"
        >
          {label}
        </Link>
      );
    } else if (href.startsWith("https://")) {
      parts.push(
        <a
          key={`${match.index}-${href}`}
          href={href}
          target="_blank"
          rel="noopener noreferrer"
          className="font-semibold text-primary-text underline underline-offset-2 hover:text-primary-text-hover"
        >
          {label}
        </a>
      );
    } else {
      parts.push(label);
    }
    lastIndex = match.index + match[0].length;
  }
  if (lastIndex < text.length) {
    parts.push(text.slice(lastIndex));
  }
  return parts;
}

function Block({ block }: { block: LegalBlock }) {
  if (block.type === "subheading") {
    return (
      <h3 className="mt-5 text-base font-semibold text-foreground">
        {block.text}
      </h3>
    );
  }
  if (block.type === "list") {
    const ListTag = block.ordered ? "ol" : "ul";
    return (
      <ListTag
        className={`mt-2 space-y-2 pl-5 text-sm leading-relaxed text-muted sm:text-base ${
          block.ordered ? "list-decimal" : "list-disc"
        }`}
      >
        {block.items.map((item) => (
          <li key={item}>{renderInline(item)}</li>
        ))}
      </ListTag>
    );
  }
  return (
    <p className="mt-3 text-sm leading-relaxed text-muted sm:text-base">
      {renderInline(block.text)}
    </p>
  );
}

export default function LegalDocument({
  eyebrow,
  title,
  version,
  effectiveLabel,
  intro,
  sections,
  crossLink,
}: LegalDocumentProps) {
  return (
    <div className="bg-gray-50">
      <div className="mx-auto max-w-5xl px-4 py-10 sm:px-6 sm:py-14 lg:px-8">
        <header className="max-w-3xl">
          <p className="text-xs font-semibold uppercase tracking-widest text-primary-text">
            {eyebrow}
          </p>
          <h1 className="mt-2 text-3xl font-bold tracking-tight sm:text-4xl">
            {title}
          </h1>
          <p className="mt-3 flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-muted">
            <span>Version {version}</span>
            <span aria-hidden="true">·</span>
            <span>Effective {effectiveLabel}</span>
          </p>
          <p className="mt-4 text-base leading-relaxed text-muted">{intro}</p>
        </header>

        <div className="mt-8 grid gap-6 lg:grid-cols-[1fr_260px]">
          <article className="order-2 rounded-xl border border-border bg-white p-5 sm:p-8 lg:order-1">
            {sections.map((section, index) => {
              const number = index + 1;
              const anchor = `section-${number}`;
              return (
                <section
                  key={section.heading}
                  id={anchor}
                  className="scroll-mt-24 border-b border-border py-6 first:pt-0 last:border-b-0 last:pb-0"
                >
                  <h2 className="text-lg font-semibold tracking-tight sm:text-xl">
                    <span className="mr-2 text-primary-text">{number}.</span>
                    {section.heading}
                  </h2>
                  <div className="mt-1">
                    {section.blocks.map((block, blockIndex) => (
                      <Block key={blockIndex} block={block} />
                    ))}
                  </div>
                </section>
              );
            })}
          </article>

          <aside className="order-1 lg:order-2">
            <nav
              aria-label="On this page"
              className="rounded-xl border border-border bg-white p-4 lg:sticky lg:top-24"
            >
              <h2 className="text-xs font-semibold uppercase tracking-widest text-muted">
                On this page
              </h2>
              <ol className="mt-2 max-h-[60vh] space-y-1 overflow-y-auto text-sm lg:max-h-[70vh]">
                {sections.map((section, index) => (
                  <li key={section.heading}>
                    <a
                      href={`#section-${index + 1}`}
                      className="flex min-h-9 items-start gap-2 rounded-md px-2 py-1.5 leading-snug text-muted transition-colors hover:bg-gray-50 hover:text-foreground"
                    >
                      <span className="w-5 shrink-0 text-right font-semibold text-primary-text">
                        {index + 1}
                      </span>
                      <span>{section.heading}</span>
                    </a>
                  </li>
                ))}
              </ol>
              <div className="mt-4 border-t border-border pt-3">
                <Link
                  href={crossLink.href}
                  className="inline-flex min-h-11 items-center text-sm font-semibold text-primary-text underline-offset-2 hover:text-primary-text-hover hover:underline"
                >
                  {crossLink.label} →
                </Link>
              </div>
            </nav>
          </aside>
        </div>

        <p className="mt-8 text-xs leading-relaxed text-muted">
          If you have questions about this document, visit our{" "}
          <Link
            href="/contact"
            className="font-semibold text-primary-text underline underline-offset-2 hover:text-primary-text-hover"
          >
            contact page
          </Link>{" "}
          or sign in to your account for account and order support.
        </p>
      </div>
    </div>
  );
}
