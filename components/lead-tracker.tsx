// Component: lead tracker.
"use client";

import { useEffect } from "react";
import { trackLead } from "@/lib/analytics";

/**
 * Rendered on /apply only right after a successful submission (?submitted=1).
 * Fires the ad conversions (Meta `Lead`, GA `generate_lead`) once per browser
 * session. The browser events carry no parameters and no applicant data. Meta also
 * gets a server-side Lead (Conversions API, lib/meta-capi.ts) with hashed email and
 * user id; `eventId` is the shared id that lets Meta merge the two into one event.
 */
export function LeadTracker({ eventId }: { eventId?: string | null }): null {
  useEffect(() => {
    try {
      if (sessionStorage.getItem("ign_lead_sent")) return;
      sessionStorage.setItem("ign_lead_sent", "1");
    } catch {
      // storage blocked: fall through and send once for this mount
    }
    trackLead(eventId ?? undefined);
  }, [eventId]);
  return null;
}
