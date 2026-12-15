/**
 * The the host platform "Glass" ambient backdrop: the worship hero photo, blurred and
 * tinted, fixed behind the page. Render as the first child of a `.glass`
 * wrapper (see globals.css); everything else floats over it on frosted cards.
 */
export function GlassBackdrop(): React.ReactElement {
  return (
    <div className="glass-ambient" aria-hidden="true">
      <div className="glass-ambient-img" />
      <div className="glass-ambient-tint" />
    </div>
  );
}
