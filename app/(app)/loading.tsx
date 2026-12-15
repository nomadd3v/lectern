import { PageSkeleton } from "@/components/skeleton";

/** Route-group fallback — routes with their own loading.tsx override this. */
export default function Loading(): React.ReactElement {
  return <PageSkeleton rows={6} />;
}
