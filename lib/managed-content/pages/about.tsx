// Default editable copy for the about page (overridable by staff via managed content).
import { Landmark } from "lucide-react";
import type { ReactNode } from "react";
import { Slot } from "@/lib/managed-content/slot";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";

/**
 * Static, managed copy for /about. This is the SINGLE source of truth for both
 * the rendered page (via <ManagedContent subtree={aboutManagedCopy(...)}>) and
 * the slot manifest (registry calls it with no args). Every literal string here
 * becomes an editable managed slot; the DYNAMIC regions of the page (markdown
 * body + admin editor, resource list + upload forms) are injected via <Slot>,
 * whose content the walker never touches.
 *
 * The two conditional empty-state sentences are gated by flags that DEFAULT to
 * true so the manifest always registers them; the page passes the real
 * conditions at render time. Gating a whole element on/off does not shift any
 * other slot id (ids are structural, counted per tag among siblings).
 */
export function aboutManagedCopy(opts?: {
  introSlot?: ReactNode;
  showIntroComingSoon?: boolean;
  materialsSlot?: ReactNode;
  showMaterialsEmpty?: boolean;
}): ReactNode {
  const {
    introSlot,
    showIntroComingSoon = true,
    materialsSlot,
    showMaterialsEmpty = true,
  } = opts ?? {};

  return (
    <div className="flex flex-col gap-6">
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <Landmark className="h-5 w-5 text-primary" />
            About Example Seminary
          </CardTitle>
        </CardHeader>
        <CardContent>
          {showIntroComingSoon && (
            <p className="text-sm text-muted-foreground">
              The seminary introduction is coming soon.
            </p>
          )}
          <Slot node={introSlot} />
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Seminary materials</CardTitle>
          <CardDescription>
            Program-wide documents — flyers, instructor bios, track overviews.
          </CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-6">
          {showMaterialsEmpty && (
            <p className="text-sm text-muted-foreground">
              No seminary materials have been posted yet.
            </p>
          )}
          <Slot node={materialsSlot} />
        </CardContent>
      </Card>
    </div>
  );
}
