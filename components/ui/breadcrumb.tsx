// UI primitive: breadcrumb.
import Link from "next/link";
import { ChevronRight } from "lucide-react";
import { Fragment } from "react";

/** Quiet trail above nested pages — the only way back once the sidebar is a drawer. */
export function Breadcrumb({
  items,
}: {
  items: { label: React.ReactNode; href?: string }[];
}): React.ReactElement {
  return (
    <nav aria-label="Breadcrumb" className="text-[13px] text-muted-foreground">
      <ol className="flex flex-wrap items-center gap-1.5">
        {items.map((item, i) => {
          const last = i === items.length - 1;
          return (
            <Fragment key={i}>
              <li className="min-w-0">
                {item.href && !last ? (
                  <Link
                    href={item.href}
                    className="focus-ring rounded-sm hover:text-foreground hover:underline"
                  >
                    {item.label}
                  </Link>
                ) : (
                  <span
                    aria-current={last ? "page" : undefined}
                    className={last ? "font-semibold text-foreground" : undefined}
                  >
                    {item.label}
                  </span>
                )}
              </li>
              {!last && (
                <li aria-hidden className="flex">
                  <ChevronRight className="h-3.5 w-3.5 opacity-70" />
                </li>
              )}
            </Fragment>
          );
        })}
      </ol>
    </nav>
  );
}
