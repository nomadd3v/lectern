import { cn } from "@/lib/utils";

/**
 * Data table. Presentation contract (UI polish phase 2):
 *  - header band: uppercase 11.5px, tinted, `scope="col"` by default
 *  - body rows: 52px min height, hairline separators, no row shadow
 *  - `numeric` on a head/cell: right-aligned tabular figures
 *  - `stickyFirstColumn`: the first column stays put while the grid scrolls
 *    sideways (≥640px only — below that the table is either stacked or narrow)
 *  - `stackOnMobile`: below 640px every row renders as a card whose cells are a
 *    labelled definition list. Labels come from each cell's `label` prop (the
 *    column name); the first cell is the card title and needs no label; a cell
 *    without a label (e.g. an actions cell) spans the card width. Pure CSS —
 *    the same DOM serves both layouts, so interactive cells (forms, inputs) are
 *    never rendered twice. Styles live in `app/globals.css` (`.table-*`).
 *  - `caption`: every table should say what it is; it is visually hidden unless
 *    `showCaption` is set. Sortable columns pass `sort` → `aria-sort`.
 */
export function Table({
  className,
  caption,
  showCaption = false,
  stackOnMobile = false,
  stickyFirstColumn = false,
  containerClassName,
  children,
  ...props
}: React.TableHTMLAttributes<HTMLTableElement> & {
  caption?: React.ReactNode;
  showCaption?: boolean;
  stackOnMobile?: boolean;
  stickyFirstColumn?: boolean;
  containerClassName?: string;
}): React.ReactElement {
  return (
    <div
      className={cn(
        "table-wrap relative w-full overflow-x-auto",
        stackOnMobile && "table-stack-wrap",
        containerClassName
      )}
    >
      <table
        className={cn(
          "w-full caption-top border-collapse text-sm",
          stackOnMobile && "table-stack",
          stickyFirstColumn && "table-sticky",
          className
        )}
        {...props}
      >
        {caption && (
          <caption
            className={cn(
              showCaption
                ? "pb-2 text-left text-sm text-muted-foreground"
                : "sr-only"
            )}
          >
            {caption}
          </caption>
        )}
        {children}
      </table>
    </div>
  );
}

export function TableHeader({
  className,
  ...props
}: React.HTMLAttributes<HTMLTableSectionElement>): React.ReactElement {
  return (
    <thead
      className={cn("table-head-band bg-[#faf9fb] [&_tr]:border-b", className)}
      {...props}
    />
  );
}

export function TableBody({
  className,
  ...props
}: React.HTMLAttributes<HTMLTableSectionElement>): React.ReactElement {
  return (
    <tbody className={cn("[&_tr:last-child]:border-0", className)} {...props} />
  );
}

export function TableRow({
  className,
  ...props
}: React.HTMLAttributes<HTMLTableRowElement>): React.ReactElement {
  return (
    <tr
      className={cn(
        "border-b border-border transition-colors hover:bg-muted/50",
        className
      )}
      {...props}
    />
  );
}

export function TableHead({
  className,
  numeric = false,
  sort,
  scope = "col",
  ...props
}: React.ThHTMLAttributes<HTMLTableCellElement> & {
  numeric?: boolean;
  /** Only for columns the user can actually sort by. */
  sort?: "ascending" | "descending" | "none";
}): React.ReactElement {
  return (
    <th
      scope={scope}
      aria-sort={sort}
      className={cn(
        "h-10 px-4 text-left align-middle text-[11.5px] font-semibold uppercase tracking-[0.06em] text-muted-foreground",
        numeric && "text-right",
        className
      )}
      {...props}
    />
  );
}

export function TableCell({
  className,
  numeric = false,
  label,
  children,
  ...props
}: React.TdHTMLAttributes<HTMLTableCellElement> & {
  numeric?: boolean;
  /**
   * Column name shown beside the value when the table stacks on mobile. The
   * value is wrapped in one element so the label/value pair stays two grid
   * items however many nodes the cell holds.
   */
  label?: string;
}): React.ReactElement {
  return (
    <td
      data-label={label}
      className={cn(
        "h-13 px-4 py-2 align-middle",
        numeric && "text-right tabular-nums",
        className
      )}
      {...props}
    >
      {label === undefined ? (
        children
      ) : (
        <div className="table-cell-value min-w-0">{children}</div>
      )}
    </td>
  );
}
