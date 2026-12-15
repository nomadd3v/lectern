// Component: session embed.
import { ExternalLink } from "lucide-react";
import { YouTubeEmbed, getYouTubeId } from "@/components/markdown";
import { buttonVariants } from "@/components/ui/button";

/**
 * Embed for a live class or recording link (ADR-008). YouTube is the only
 * allowlisted provider: it renders a JSX-built youtube-nocookie iframe. Any
 * other https link is never framed; it becomes a plain new-tab button.
 */
export function SessionEmbed({
  url,
  title,
  linkLabel,
}: {
  url: string;
  title: string;
  linkLabel: string;
}): React.ReactElement | null {
  if (getYouTubeId(url)) return <YouTubeEmbed url={url} title={title} />;
  if (!/^https:\/\//i.test(url)) return null;
  return (
    <a
      href={url}
      target="_blank"
      rel="noreferrer noopener"
      className={buttonVariants({ className: "self-start" })}
    >
      <ExternalLink className="h-4 w-4" /> {linkLabel}
    </a>
  );
}
