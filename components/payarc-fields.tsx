// Component: payarc fields.
"use client";

import { useEffect, useRef, useState } from "react";
import { Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { startCoursePayment } from "@/lib/actions/payments";

/**
 * PayArc embedded hosted-fields tokenizer (ADR-012 embedded rail). Loads jQuery +
 * PayArc's `iframeprocess.js`, which injects card-number / expiry / CVV iframes
 * into the tagged divs so the PAN never touches our DOM or server (PCI SAQ-A).
 * `getPayarcToken()` tokenizes; the opaque token is charged server-side by
 * `startCoursePayment`. Recipe verified in the 2026-07-22 spike.
 *
 * ⚠ Card tokenization used to 403 pending PayArc's merchant CNP-gateway config.
 * That is fixed: PayArc resolved the sandbox gateway ticket (a missed account configuration on
 * their side) and tokenization has worked in our sandbox since 2026-07-28. The
 * token success shape is still extracted defensively below — worth re-checking
 * against a live token payload.
 *
 * Fixed element IDs (the SDK binds by them) mean only ONE instance may be mounted
 * at a time — always host this inside a single, one-at-a-time modal.
 */

type Globals = {
  initPayarcTokenizer?: (clientId: string, settings: unknown) => void;
  getPayarcToken?: (buttonEl: HTMLElement) => void;
};

/**
 * PayArc's SDK reads `#payarc-styles`.innerText on each iframe's onload and
 * postMessages it INTO the (cross-origin) field iframe, where it styles the
 * internal `.payarc-label` / `.payarc-input`. Without this element the SDK throws
 * on `.innerText` and the fields fall back to PayArc's default serif look. So this
 * is the ONLY way to theme the card inputs — hide PayArc's redundant label and
 * match the app's font. The wrapper div supplies the visible bordered box.
 */
const PAYARC_FIELD_CSS = `
  body { margin: 0; }
  .payarc-label { display: none !important; }
  .payarc-input {
    box-sizing: border-box;
    width: 100%;
    height: 42px;
    border: 0;
    outline: 0;
    padding: 0 12px;
    background: transparent;
    font-family: "Open Sans", ui-sans-serif, system-ui, sans-serif;
    font-size: 15px;
    color: #1f2626;
  }
  .payarc-input::placeholder { color: #94a3b8; }
  .payarc-input-error { color: #d9534f; }
`;

function loadScript(src: string): Promise<void> {
  return new Promise((resolve, reject) => {
    const existing = document.querySelector<HTMLScriptElement>(`script[src="${src}"]`);
    if (existing) {
      if (existing.dataset.loaded === "1") resolve();
      else {
        existing.addEventListener("load", () => resolve());
        existing.addEventListener("error", () => reject(new Error(`load ${src}`)));
      }
      return;
    }
    const s = document.createElement("script");
    s.src = src;
    s.async = false;
    s.addEventListener("load", () => {
      s.dataset.loaded = "1";
      resolve();
    });
    s.addEventListener("error", () => reject(new Error(`load ${src}`)));
    document.head.appendChild(s);
  });
}

export function PayarcFields({
  clientId,
  sdkUrl,
  courseId,
  tier,
  plan,
  amountLabel,
  termsAccepted,
  onPaid,
}: {
  clientId: string;
  sdkUrl: string;
  courseId: string;
  tier: "live" | "recorded";
  plan: "full" | "instalment";
  amountLabel: string;
  /** The non-refundable acknowledgment; the server re-checks it. */
  termsAccepted: boolean;
  onPaid: () => void;
}): React.ReactElement {
  const [ready, setReady] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Read through a ref so ticking the box never re-initialises the tokenizer
  // (which would wipe the card the payer has already typed).
  const termsRef = useRef(termsAccepted);
  useEffect(() => {
    termsRef.current = termsAccepted;
  }, [termsAccepted]);
  const choiceRef = useRef({ tier, plan });
  useEffect(() => {
    choiceRef.current = { tier, plan };
  }, [tier, plan]);

  useEffect(() => {
    let cancelled = false;

    async function submitToken(raw: unknown): Promise<void> {
      // The hosted-fields success shape is unverified (gateway 403s). Pull the
      // token id out of the likeliest fields, defensively.
      const r = (raw ?? {}) as Record<string, unknown>;
      const data = (r.data ?? {}) as Record<string, unknown>;
      const token =
        (r.token as string) ??
        (r.id as string) ??
        (r.token_id as string) ??
        (data.id as string) ??
        "";
      if (!token) {
        setBusy(false);
        setError("Card tokenized but no token was returned. Please try again.");
        return;
      }
      const result = await startCoursePayment({
        token,
        courseId,
        tier: choiceRef.current.tier,
        plan: choiceRef.current.plan,
        termsAccepted: termsRef.current,
      });
      if (cancelled) return;
      setBusy(false);
      if (result.ok) onPaid();
      else setError(result.message);
    }

    const settings = {
      FORM_STATUS: "form-status",
      INITIATE_PAYMENT: "initiate-payment",
      FIELDS_CONTAINER: "card-token-container",
      TOKEN_CALLBACK: {
        success: (obj: { response?: string }) => {
          let parsed: unknown = obj;
          try {
            if (typeof obj?.response === "string") parsed = JSON.parse(obj.response);
          } catch {
            parsed = obj;
          }
          void submitToken(parsed);
        },
        error: (obj: {
          status?: number;
          statusText?: string;
          responseText?: string;
          responseJSON?: unknown;
        }) => {
          setBusy(false);
          // Surface PayArc's own reason (jQuery XHR shape): "Couldn't tokenize"
          // alone left us guessing between a ZIP 422, a 403 and a 409 limit.
          console.error("[payarc] tokenize failed", obj?.status, obj?.responseText);
          let reason = "";
          try {
            const j = (obj?.responseJSON ?? JSON.parse(obj?.responseText ?? "")) as {
              message?: unknown;
              errors?: unknown;
            };
            const m = j?.message ?? j?.errors;
            reason = typeof m === "string" ? m : m ? JSON.stringify(m) : "";
          } catch {
            reason = obj?.statusText ?? "";
          }
          setError(
            `Couldn’t process the card${obj?.status ? ` (${obj.status})` : ""}${
              reason ? ` — ${reason.slice(0, 160)}` : ""
            }. Please check the details and try again, or contact the seminary office.`
          );
        },
        paymentWindowClosed: () => setBusy(false),
      },
    };

    // PayArc injects each field as a cross-origin <iframe style="all: inherit">.
    // With no definite size it defaults to 300×150 and the CVV overflows the modal.
    // Force width/height inline with `important` (Tailwind's build strips CSS
    // `!important`, and the inline `all: inherit` beats a normal stylesheet rule).
    // The 44px height also makes PayArc render its compact single-input layout.
    const clampIframes = (): void => {
      document
        .querySelectorAll<HTMLIFrameElement>("#card-token-container iframe")
        .forEach((f) => {
          f.style.setProperty("width", "100%", "important");
          f.style.setProperty("height", "100%", "important");
          f.style.setProperty("display", "block", "important");
          f.style.setProperty("border", "0", "important");
        });
    };

    let observer: MutationObserver | null = null;
    const timers: number[] = [];

    (async () => {
      try {
        await loadScript("https://code.jquery.com/jquery-3.7.1.min.js");
        await loadScript(sdkUrl);
        const g = window as unknown as Globals;
        if (typeof g.initPayarcTokenizer !== "function") {
          throw new Error("PayArc SDK did not expose initPayarcTokenizer");
        }
        if (cancelled) return;
        g.initPayarcTokenizer(clientId, settings);
        setReady(true);

        // Clamp on inject + re-clamp after PayArc's onload restyles the iframes.
        const container = document.getElementById("card-token-container");
        clampIframes();
        if (container) {
          observer = new MutationObserver(clampIframes);
          observer.observe(container, { childList: true, subtree: true });
        }
        [100, 400, 1000, 2000].forEach((ms) =>
          timers.push(window.setTimeout(clampIframes, ms))
        );
      } catch {
        if (!cancelled) setError("Couldn’t load the secure card form. Please refresh and try again.");
      }
    })();

    return () => {
      cancelled = true;
      observer?.disconnect();
      timers.forEach((t) => clearTimeout(t));
    };
  }, [clientId, sdkUrl, courseId, onPaid]);

  function handlePay(): void {
    setError(null);
    setBusy(true);
    const g = window as unknown as Globals;
    const btn = document.getElementById("initiate-payment");
    if (typeof g.getPayarcToken === "function" && btn) {
      g.getPayarcToken(btn);
    } else {
      setBusy(false);
      setError("Secure card form isn’t ready yet.");
    }
  }

  return (
    <div className="flex flex-col gap-3">
      {/* PayArc reads .innerText off this on iframe load. It must be rendered
          (not display:none, or innerText returns "") — park it off-screen. */}
      <pre
        id="payarc-styles"
        aria-hidden="true"
        style={{ position: "absolute", left: "-9999px", top: 0, whiteSpace: "pre" }}
      >
        {PAYARC_FIELD_CSS}
      </pre>

      <div id="form-status" className="min-h-[1rem] text-sm text-destructive" />

      {/* PayArc injects a cross-origin card iframe into each tagged div. The
          divs carry a definite height so the `all: inherit` iframe inherits it. */}
      <div id="card-token-container" className="flex flex-col gap-3">
        <div
          id="credit-card-number"
          data-payarc="CARD_NUMBER"
          data-placeholder="Card number"
          className="h-11 overflow-hidden rounded-md border"
        />
        <div className="flex gap-3">
          <div
            id="credit-card-exp"
            data-payarc="EXP"
            data-placeholder="MM/YY"
            className="h-11 flex-1 overflow-hidden rounded-md border"
          />
          <div
            id="credit-card-cvv"
            data-payarc="CVV"
            data-placeholder="CVV"
            className="h-11 flex-1 overflow-hidden rounded-md border"
          />
          {/* Live merchants require AVS ZIP — the portal 422s "Missing or
              unexpected fields: ZIP" without it (sandbox never asked). */}
          <div
            id="credit-card-zip"
            data-payarc="ZIP"
            data-placeholder="ZIP"
            className="h-11 flex-1 overflow-hidden rounded-md border"
          />
        </div>
      </div>

      {error && (
        <p className="rounded-md bg-destructive/10 px-3 py-2 text-sm text-destructive">{error}</p>
      )}

      <Button
        id="initiate-payment"
        type="button"
        onClick={handlePay}
        disabled={!ready || busy || !termsAccepted}
        className="w-full"
      >
        {busy ? (
          <>
            <Loader2 className="mr-2 h-4 w-4 animate-spin" /> Processing…
          </>
        ) : (
          `Pay ${amountLabel}`
        )}
      </Button>
      <p className="text-center text-xs text-muted-foreground">
        Secured by PayArc · your card details never touch our servers.
      </p>
    </div>
  );
}
