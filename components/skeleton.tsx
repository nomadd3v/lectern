/** Pulsing placeholder block for route `loading.tsx` skeletons. */
export function Skeleton({ className = "" }: { className?: string }): React.ReactElement {
  return <div aria-hidden className={`animate-pulse rounded-md bg-muted ${className}`} />;
}

export function PageSkeleton({
  cards = 0,
  rows = 0,
}: {
  cards?: number;
  rows?: number;
}): React.ReactElement {
  return (
    <div className="space-y-6" role="status" aria-busy="true" aria-label="Loading">
      <div className="space-y-2">
        <Skeleton className="h-8 w-56" />
        <Skeleton className="h-4 w-80 max-w-full" />
      </div>
      {cards > 0 && (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {Array.from({ length: cards }, (_, i) => (
            <Skeleton key={i} className="h-28" />
          ))}
        </div>
      )}
      {rows > 0 && (
        <div className="space-y-2">
          {Array.from({ length: rows }, (_, i) => (
            <Skeleton key={i} className="h-12" />
          ))}
        </div>
      )}
      <span className="sr-only">Loading…</span>
    </div>
  );
}
