// Loading skeleton for `/dashboard`.
import { PageSkeleton } from "@/components/skeleton";

export default function Loading(): React.ReactElement {
  return <PageSkeleton cards={3} rows={4} />;
}
