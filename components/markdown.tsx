// Component: markdown.
import ReactMarkdown, {
  defaultUrlTransform,
  type Components,
} from "react-markdown";
import {
  BookOpen,
  Heart,
  Info,
  Lightbulb,
  Megaphone,
  PencilLine,
  TriangleAlert,
  type LucideIcon,
} from "lucide-react";
import rehypeSanitize from "rehype-sanitize";
import remarkDirective from "remark-directive";
import remarkGfm from "remark-gfm";
import { Quizlet, type QuizletLessonContext } from "@/components/quizlet";
import { createSlugger } from "@/lib/heading-outline";
import { remarkLmsDirectives, sanitizeSchema } from "@/lib/markdown-directives";
import { cn } from "@/lib/utils";

/**
 * Sanitized markdown renderer for all user-authored content (lessons,
 * assignments, discussions). rehype-sanitize is non-negotiable: students and
 * instructors both author content.
 *
 * authoring-v2 (P2.3): extended with remark-directive + custom react-markdown
 * components for the block directives in ADR-006's serialization contract —
 * `:::callout`, `:::columns`/`::col`, `:::youtube`, `:::quizlet` — plus GFM
 * table styling and `storage://` image resolution. The directive transform and
 * widened sanitize schema live in `lib/markdown-directives.ts` (pure, so the
 * e2e suite exercises the exact shipped logic). SECURITY (locked decision 12 /
 * ADR-008): NO rehype-raw, ever; no dangerouslySetInnerHTML; the YouTube iframe
 * src is built in JSX from the parsed 11-char id only.
 */

const CALLOUT_STYLES: Record<
  string,
  { wrap: string; label: string; icon: LucideIcon }
> = {
  note: {
    wrap: "border-primary/30 bg-secondary/50 text-foreground",
    label: "Note",
    icon: Info,
  },
  tip: {
    wrap: "border-success/40 bg-success/10 text-foreground",
    label: "Tip",
    icon: Lightbulb,
  },
  attention: {
    wrap: "border-amber-400/60 bg-amber-500/10 text-foreground",
    label: "Attention",
    icon: Megaphone,
  },
  warning: {
    wrap: "border-destructive/40 bg-destructive/10 text-foreground",
    label: "Warning",
    icon: TriangleAlert,
  },
  // Design-pass variants (a design note (not included)): recurring
  // workbook sections land as semantically-styled callouts.
  scripture: {
    wrap: "border-primary/40 bg-primary/5 text-foreground",
    label: "Scripture",
    icon: BookOpen,
  },
  prayer: {
    wrap: "border-primary/30 bg-secondary/50 text-foreground",
    label: "Prayer",
    icon: Heart,
  },
  activity: {
    wrap: "border-amber-400/60 bg-amber-500/10 text-foreground",
    label: "Activity",
    icon: PencilLine,
  },
};

/** Optional resolver so lessons with `storage://` images can render signed
 *  URLs. It runs on the server (during render); the renderer NEVER fetches
 *  storage itself. When absent, a neutral placeholder is shown. */
export type StorageImageResolver = (path: string) => string | null | undefined;

interface MarkdownProps {
  children: string;
  /** Wires all-correct quizlets to the existing lesson completion flow. */
  lessonContext?: QuizletLessonContext;
  /** Maps a `storage://<path>` ref to a ready-to-use (signed) URL. */
  resolveStorageImage?: StorageImageResolver;
  /**
   * Stamp ids on h1–h3 so an outline rail can link to them (lesson page).
   * Ids come from `lib/heading-outline.ts`, the same slugger the rail uses.
   * Off by default: several markdown blocks on one page would collide.
   */
  anchorHeadings?: boolean;
  /** Extra classes on the prose wrapper, e.g. `prose-reading`. */
  className?: string;
}

/** Visible text of rendered markdown children (for heading slugs). */
function textOf(node: React.ReactNode): string {
  if (node == null || typeof node === "boolean") return "";
  if (typeof node === "string" || typeof node === "number") return String(node);
  if (Array.isArray(node)) return node.map(textOf).join("");
  if (typeof node === "object" && "props" in node) {
    return textOf((node.props as { children?: React.ReactNode }).children);
  }
  return "";
}

export function Markdown({
  children,
  lessonContext,
  resolveStorageImage,
  anchorHeadings = false,
  className,
}: MarkdownProps): React.ReactElement {
  const slug = createSlugger();
  const heading = (Tag: "h1" | "h2" | "h3") => {
    function AnchoredHeading({
      children,
    }: {
      children?: React.ReactNode;
    }): React.ReactElement {
      return (
        <Tag
          id={slug(textOf(children).replace(/\s+/g, " ").trim())}
          className="scroll-mt-6"
        >
          {children}
        </Tag>
      );
    }
    return AnchoredHeading;
  };
  const anchored = anchorHeadings
    ? { h1: heading("h1"), h2: heading("h2"), h3: heading("h3") }
    : {};
  const components = {
    ...anchored,
    lmscallout: ({ type, children }: { type?: string; children?: React.ReactNode }) => {
      const style = CALLOUT_STYLES[type ?? "note"] ?? CALLOUT_STYLES.note;
      const Icon = style.icon;
      return (
        <div className={cn("my-2 flex gap-3 rounded-lg border p-3", style.wrap)}>
          <Icon aria-hidden className="mt-0.5 h-5 w-5 shrink-0" />
          <div className="min-w-0 flex-1">
            <p className="mb-1 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
              {style.label}
            </p>
            {children}
          </div>
        </div>
      );
    },
    lmscolumns: ({ children }: { children?: React.ReactNode }) => (
      <div className="my-2 grid grid-cols-1 gap-4 sm:grid-cols-2">{children}</div>
    ),
    lmscol: ({ children }: { children?: React.ReactNode }) => (
      <div className="min-w-0">{children}</div>
    ),
    lmsyoutube: ({ url }: { url?: string }) =>
      url ? <YouTubeEmbed url={url} /> : null,
    lmsquizlet: ({ payload }: { payload?: string }) => (
      <Quizlet payload={String(payload ?? "")} lessonContext={lessonContext} />
    ),
    img: ({ src, alt }: { src?: string; alt?: string }) => {
      if (typeof src === "string" && src.startsWith("storage://")) {
        const path = src.slice("storage://".length);
        const resolved = resolveStorageImage?.(path);
        if (resolved) {
          // eslint-disable-next-line @next/next/no-img-element
          return <img src={resolved} alt={alt ?? ""} className="max-w-full rounded-lg" />;
        }
        return (
          <span className="my-2 flex min-h-24 items-center justify-center rounded-lg border border-dashed border-border bg-muted px-4 text-center text-xs text-muted-foreground">
            {alt ? `Image: ${alt}` : "Image"} (not available in this view)
          </span>
        );
      }
      // eslint-disable-next-line @next/next/no-img-element
      return <img src={src} alt={alt ?? ""} className="max-w-full rounded-lg" />;
    },
    table: ({ children }: { children?: React.ReactNode }) => (
      <div className="my-2 overflow-x-auto">
        <table className="w-full border-collapse text-sm">{children}</table>
      </div>
    ),
    thead: ({ children }: { children?: React.ReactNode }) => (
      <thead className="bg-muted">{children}</thead>
    ),
    th: ({ children }: { children?: React.ReactNode }) => (
      <th className="border border-border px-3 py-1.5 text-left font-semibold">
        {children}
      </th>
    ),
    td: ({ children }: { children?: React.ReactNode }) => (
      <td className="border border-border px-3 py-1.5">{children}</td>
    ),
  };

  return (
    <div className={cn("prose-lms text-sm", className)}>
      <ReactMarkdown
        remarkPlugins={[remarkGfm, remarkDirective, remarkLmsDirectives]}
        rehypePlugins={[[rehypeSanitize, sanitizeSchema]]}
        components={components as Components}
        // defaultUrlTransform strips non-http(s) protocols, emptying
        // `storage://` image srcs before the img renderer can resolve them.
        // Pass storage:// through — the img component either swaps it for a
        // signed URL or renders the placeholder, and rehype-sanitize already
        // allowlists the storage protocol for src.
        urlTransform={(url) =>
          url.startsWith("storage://") ? url : defaultUrlTransform(url)
        }
      >
        {children}
      </ReactMarkdown>
    </div>
  );
}

/** Extract a YouTube video id from watch/share/embed URL forms, else null. */
export function getYouTubeId(url: string): string | null {
  const match = url.match(
    /(?:youtube\.com\/(?:watch\?(?:[^#\s]*&)?v=|embed\/|shorts\/|live\/)|youtu\.be\/)([\w-]{11})/
  );
  return match ? match[1] : null;
}

export function YouTubeEmbed({
  url,
  title = "Video",
}: {
  url: string;
  title?: string;
}): React.ReactElement | null {
  const id = getYouTubeId(url);
  if (!id) return null;
  return (
    <div className="aspect-video w-full overflow-hidden rounded-lg border border-border">
      <iframe
        src={`https://www.youtube-nocookie.com/embed/${id}`}
        title={title}
        className="h-full w-full"
        allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
        referrerPolicy="no-referrer"
        allowFullScreen
      />
    </div>
  );
}
