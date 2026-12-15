// Component: link title autofill.
"use client";

import { useState, useTransition } from "react";
import { Input } from "@/components/ui/input";
import { fetchLinkMetadata } from "@/lib/actions/metadata";

/**
 * Title + URL field pair for link-attachment forms (lesson materials, course
 * resources). Blurring the URL field — only while the title is still empty —
 * calls fetchLinkMetadata to autofill the title (YouTube via oEmbed,
 * everything else via <title>/og:title). Both inputs keep plain name=
 * attributes so they submit as ordinary FormData fields inside the
 * surrounding AuthForm; `children` renders any extra fields (e.g. Author)
 * between title and URL to preserve a form's existing field order.
 */
export function LinkTitleAutofill({
  courseId,
  children,
  titleName = "title",
  urlName = "url",
  urlPlaceholder = "https://…",
}: {
  courseId: string;
  children?: React.ReactNode;
  titleName?: string;
  urlName?: string;
  urlPlaceholder?: string;
}): React.ReactElement {
  const [title, setTitle] = useState("");
  const [url, setUrl] = useState("");
  const [pending, startTransition] = useTransition();

  function handleUrlBlur(): void {
    if (title.trim() || !url.trim()) return;
    startTransition(async () => {
      const result = await fetchLinkMetadata({ courseId, url });
      if (result.title) setTitle(result.title);
    });
  }

  return (
    <>
      <Input
        name={titleName}
        placeholder={pending ? "Looking up title…" : "Title"}
        value={title}
        onChange={(e) => setTitle(e.target.value)}
        required
      />
      {children}
      <Input
        name={urlName}
        type="url"
        placeholder={urlPlaceholder}
        value={url}
        onChange={(e) => setUrl(e.target.value)}
        onBlur={handleUrlBlur}
        required
      />
    </>
  );
}
