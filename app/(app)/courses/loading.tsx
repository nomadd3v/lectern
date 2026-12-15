// Loading skeleton for `/courses`.
import { PageSkeleton } from "@/components/skeleton";

export default function Loading(): React.ReactElement {
  return <PageSkeleton cards={6} />;
}
