import Link from "next/link";

type PaginationProps = {
  page: number;
  totalPages: number;
  buildHref: (page: number) => string;
  className?: string;
};

function pageItems(page: number, totalPages: number): (number | "gap")[] {
  if (totalPages <= 7) {
    return Array.from({ length: totalPages }, (_, index) => index + 1);
  }
  const start = Math.max(2, page - 1);
  const end = Math.min(totalPages - 1, page + 1);
  const items: (number | "gap")[] = [1];
  if (start > 2) items.push("gap");
  for (let item = start; item <= end; item += 1) items.push(item);
  if (end < totalPages - 1) items.push("gap");
  items.push(totalPages);
  return items;
}

export default function Pagination({
  page,
  totalPages,
  buildHref,
  className = "",
}: PaginationProps) {
  if (totalPages <= 1) return null;

  const linkClass =
    "inline-flex min-h-11 items-center justify-center rounded-lg border border-border bg-white px-3.5 py-2 text-sm font-semibold text-foreground transition-colors hover:border-primary/40 hover:text-primary-text-hover";
  const disabledClass =
    "inline-flex min-h-11 items-center justify-center rounded-lg border border-border bg-gray-100 px-3.5 py-2 text-sm font-semibold text-muted";

  return (
    <nav
      aria-label="Pagination"
      className={`flex flex-wrap items-center justify-between gap-3 ${className}`}
    >
      <p className="text-sm text-muted">
        Page {page} of {totalPages}
      </p>
      <div className="flex flex-wrap items-center gap-1.5">
        {page > 1 ? (
          <Link href={buildHref(page - 1)} className={linkClass} rel="prev">
            Previous
          </Link>
        ) : (
          <span aria-disabled="true" className={disabledClass}>
            Previous
          </span>
        )}
        {pageItems(page, totalPages).map((item, index) =>
          item === "gap" ? (
            <span
              key={`gap-${index}`}
              className="px-1.5 text-sm text-muted"
              aria-hidden="true"
            >
              …
            </span>
          ) : (
            <Link
              key={item}
              href={buildHref(item)}
              aria-current={item === page ? "page" : undefined}
              aria-label={`Page ${item}`}
              className={
                item === page
                  ? "inline-flex min-h-11 items-center justify-center rounded-lg border border-primary bg-primary px-3.5 py-2 text-sm font-semibold text-foreground"
                  : linkClass
              }
            >
              {item}
            </Link>
          )
        )}
        {page < totalPages ? (
          <Link href={buildHref(page + 1)} className={linkClass} rel="next">
            Next
          </Link>
        ) : (
          <span aria-disabled="true" className={disabledClass}>
            Next
          </span>
        )}
      </div>
    </nav>
  );
}
