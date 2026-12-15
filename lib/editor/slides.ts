// Present mode (a design note (not included)): split a lesson's stored
// markdown into slide-sized slices. Pure and deterministic — a VIEW over
// content_md, never a stored format. Splits before every h1/h2 line that sits
// at container depth 0 (never inside a ::: directive or a ``` code fence);
// content before the first heading is its own opening slide; a headingless
// lesson is one slide.

const HEADING = /^#{1,2}\s+\S/;
const FENCE = /^\s*(```|~~~)/;
// A ::: line either opens a container (":::name…") or closes one (":::").
const DIRECTIVE_OPEN = /^\s*:::\S/;
const DIRECTIVE_CLOSE = /^\s*:::\s*$/;

export function splitSlides(md: string): string[] {
  const lines = md.split("\n");
  const slides: string[] = [];
  let current: string[] = [];
  let directiveDepth = 0;
  let inFence = false;

  const flush = (): void => {
    const s = current.join("\n").trim();
    if (s) slides.push(s);
    current = [];
  };

  for (const line of lines) {
    if (FENCE.test(line)) inFence = !inFence;
    if (!inFence) {
      if (DIRECTIVE_OPEN.test(line)) directiveDepth++;
      else if (DIRECTIVE_CLOSE.test(line)) directiveDepth = Math.max(0, directiveDepth - 1);
      else if (directiveDepth === 0 && HEADING.test(line)) flush();
    }
    current.push(line);
  }
  flush();
  return slides.length ? slides : [md.trim()];
}
