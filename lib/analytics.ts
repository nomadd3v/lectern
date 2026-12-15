/**
 * Client-side analytics helpers (Clarity, GA4, Meta Pixel). IDs come from
 * NEXT_PUBLIC_* env vars and are validated by shape: an unset or malformed value
 * means that tool simply does not load. No function here ever takes PII; browser
 * events carry no parameters. (Applicant identifiers go to Meta only from the
 * server, hashed, via lib/meta-capi.ts; the optional event id here is just the
 * dedup key shared with that server event.)
 */

const pick = (raw: string | undefined, re: RegExp): string | null =>
  raw && re.test(raw) ? raw : null;

export const CLARITY_ID = pick(process.env.NEXT_PUBLIC_CLARITY_ID, /^[a-z0-9]{6,20}$/);
export const GA_ID = pick(process.env.NEXT_PUBLIC_GA_ID, /^G-[A-Z0-9]{6,16}$/);
export const META_PIXEL_ID = pick(process.env.NEXT_PUBLIC_META_PIXEL_ID, /^\d{6,20}$/);

type AnyFn = (...args: unknown[]) => void;
type Tracking = Window & {
  dataLayer?: unknown[];
  gtag?: AnyFn;
  fbq?: AnyFn;
  clarity?: AnyFn;
} & Record<string, unknown>;

const w = (): Tracking => window as unknown as Tracking;

/** gtag() stub that works before the GA library has finished loading (queues on dataLayer). */
function ensureGtag(): AnyFn {
  const win = w();
  win.dataLayer = win.dataLayer ?? [];
  if (!win.gtag) {
    win.gtag = function () {
      // The GA library requires the `arguments` object itself, not an array.
      // eslint-disable-next-line prefer-rest-params
      win.dataLayer!.push(arguments);
    };
  }
  return win.gtag;
}

/** Stop recording/sending once the visitor leaves a marketing page. */
export function pauseTracking(): void {
  const win = w();
  if (CLARITY_ID) win.clarity?.("stop");
  if (GA_ID) win[`ga-disable-${GA_ID}`] = true;
  if (META_PIXEL_ID) win.fbq?.("consent", "revoke");
}

/** Resume on a marketing page and count the client-side navigation as a page view. */
export function resumeAndTrackPageView(): void {
  const win = w();
  if (CLARITY_ID) win.clarity?.("start");
  if (GA_ID) {
    win[`ga-disable-${GA_ID}`] = false;
    ensureGtag()("event", "page_view");
  }
  if (META_PIXEL_ID) {
    win.fbq?.("consent", "grant");
    win.fbq?.("track", "PageView");
  }
}

/**
 * Fire the lead conversion after a successful application. No parameters, no PII.
 * `eventId` must equal the server-side CAPI event_id so Meta dedupes the pair.
 */
export function trackLead(eventId?: string): void {
  if (typeof window === "undefined") return;
  if (GA_ID) ensureGtag()("event", "generate_lead");
  if (META_PIXEL_ID) {
    // The pixel snippet loads afterInteractive; wait briefly for its fbq stub.
    let tries = 0;
    const timer = window.setInterval(() => {
      const fbq = w().fbq;
      if (fbq) {
        if (eventId) fbq("track", "Lead", {}, { eventID: eventId });
        else fbq("track", "Lead");
        window.clearInterval(timer);
      } else if (++tries > 40) {
        window.clearInterval(timer);
      }
    }, 250);
  }
}

/**
 * Fire the request-info conversion (Meta `Contact` only; no GA generate_lead, because
 * Lead keeps meaning "application submitted"). No parameters, no PII. `eventId` must
 * equal the server-side CAPI event_id so Meta dedupes the pair.
 */
export function trackContact(eventId?: string): void {
  if (typeof window === "undefined" || !META_PIXEL_ID) return;
  let tries = 0;
  const timer = window.setInterval(() => {
    const fbq = w().fbq;
    if (fbq) {
      if (eventId) fbq("track", "Contact", {}, { eventID: eventId });
      else fbq("track", "Contact");
      window.clearInterval(timer);
    } else if (++tries > 40) {
      window.clearInterval(timer);
    }
  }, 250);
}
