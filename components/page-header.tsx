import { cn } from "@/lib/utils";

/**
 * The one page-title block: eyebrow (kicker), Lato display h1, muted lede,
 * actions right-aligned (they wrap under the title below `sm`). Every signed-in
 * page renders exactly one of these — and nothing else on the page is an h1.
 *
 * Two ways to fill it:
 *  - props: `<PageHeader kicker="Admin" title="Users" lede="…" actions={…} />`
 *  - children, for managed-copy pages whose strings must stay literal JSX
 *    children so `lib/managed-content/walk.tsx` can see them (it never walks
 *    props): `<PageHeader><PageHeaderTitle>Users</PageHeaderTitle>…</PageHeader>`
 */
export function PageHeader({
  kicker,
  title,
  lede,
  actions,
  breadcrumb,
  className,
  children,
  ...props
}: Omit<React.HTMLAttributes<HTMLElement>, "title"> & {
  kicker?: React.ReactNode;
  title?: React.ReactNode;
  lede?: React.ReactNode;
  actions?: React.ReactNode;
  breadcrumb?: React.ReactNode;
}): React.ReactElement {
  return (
    <header
      className={cn(
        "flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between sm:gap-6",
        className
      )}
      {...props}
    >
      <div className="flex min-w-0 flex-col gap-1.5">
        {breadcrumb && <div className="mb-1 text-sm">{breadcrumb}</div>}
        {kicker !== undefined && <PageHeaderKicker>{kicker}</PageHeaderKicker>}
        {title !== undefined && <PageHeaderTitle>{title}</PageHeaderTitle>}
        {lede !== undefined && <PageHeaderLede>{lede}</PageHeaderLede>}
        {children}
      </div>
      {actions && (
        <div className="flex shrink-0 flex-wrap items-center gap-2">
          {actions}
        </div>
      )}
    </header>
  );
}

export function PageHeaderKicker({
  className,
  ...props
}: React.HTMLAttributes<HTMLParagraphElement>): React.ReactElement {
  return <p className={cn("eyebrow", className)} {...props} />;
}

export function PageHeaderTitle({
  className,
  ...props
}: React.HTMLAttributes<HTMLHeadingElement>): React.ReactElement {
  return (
    <h1
      className={cn(
        "font-display text-[28px] font-black leading-[1.15] tracking-[-0.012em] text-foreground",
        className
      )}
      {...props}
    />
  );
}

export function PageHeaderLede({
  className,
  ...props
}: React.HTMLAttributes<HTMLParagraphElement>): React.ReactElement {
  return (
    <p
      className={cn("max-w-[64ch] text-[15px] text-muted-foreground", className)}
      {...props}
    />
  );
}
