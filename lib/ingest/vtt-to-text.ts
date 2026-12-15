/**
 * WebVTT caption file -> plain paragraphs (pure, no I/O). Cloudflare Stream's
 * AI captions are all-lowercase and unpunctuated; that is fine, the condense
 * pass cleans them up. Steps: drop the WEBVTT header and NOTE/STYLE/REGION
 * blocks, cue ids and timestamp lines, strip inline tags (<c>, <v Name>,
 * <00:01:02.000>), decode the few HTML entities VTT allows, collapse
 * consecutive duplicate cue lines (rolling captions repeat), then join into
 * paragraphs of about `wordsPerParagraph` words.
 */
export function vttToText(vtt: string, wordsPerParagraph = 120): string {
  const lines = vtt.replace(/^﻿/, "").replace(/\r\n?/g, "\n").split("\n");
  const kept: string[] = [];
  let inCue = false;
  let skipBlock = false;
  let prev = "";

  for (const raw of lines) {
    const line = raw.trim();
    if (line === "") {
      inCue = false;
      skipBlock = false;
      continue;
    }
    if (skipBlock) continue;
    if (/^WEBVTT\b/.test(line)) {
      skipBlock = true; // header block (may carry metadata lines)
      continue;
    }
    if (/^(NOTE|STYLE|REGION)\b/.test(line) && !inCue) {
      skipBlock = true;
      continue;
    }
    if (line.includes("-->")) {
      inCue = true; // timestamp line (cue settings ride on it)
      continue;
    }
    if (!inCue) continue; // a cue id line (before its timestamp) or stray text outside a cue

    const text = line
      .replace(/<[^>]*>/g, "")
      .replace(/&nbsp;/g, " ")
      .replace(/&lt;/g, "<")
      .replace(/&gt;/g, ">")
      .replace(/&amp;/g, "&")
      .replace(/\s+/g, " ")
      .trim();
    if (!text || text === prev) continue;
    kept.push(text);
    prev = text;
  }

  const words = kept.join(" ").split(/\s+/).filter(Boolean);
  const paragraphs: string[] = [];
  for (let i = 0; i < words.length; i += wordsPerParagraph) {
    paragraphs.push(words.slice(i, i + wordsPerParagraph).join(" "));
  }
  return paragraphs.join("\n\n");
}
