// Loading skeleton for `/billing`.
import { PageSkeleton } from "@/components/skeleton";

export default function Loading(): React.ReactElement {
  return <PageSkeleton cards={2} rows={5} />;
}
