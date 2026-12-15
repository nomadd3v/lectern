import { DocxSkeleton } from "@/components/docx-viewer";

// Shown instantly on click (and prefetched with the link) while /files resolves
// the row + signs the URL, so the click never lands on a blank page.
export default function Loading(): React.ReactElement {
  return <DocxSkeleton />;
}
