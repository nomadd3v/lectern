// Component: analytics.
"use client";

import Script from "next/script";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { isAnalyticsPath } from "@/lib/public-routes";
import {
  CLARITY_ID,
  GA_ID,
  META_PIXEL_ID,
  pauseTracking,
  resumeAndTrackPageView,
} from "@/lib/analytics";

/**
 * Microsoft Clarity, Google Analytics and the Meta Pixel, on public marketing
 * pages ONLY (lib/public-routes.ts ANALYTICS_PATHS: exact paths such as /,
 * /program, /apply, /what-we-believe, /privacy). Login, signup, reset, billing and
 * the whole signed-in (app) group never load them. Each tool renders nothing
 * when its NEXT_PUBLIC_* ID is unset.
 *
 * A client-side navigation from a marketing page into a non-marketing page does
 * not reload the document, so already-loaded tags are paused there
 * (clarity stop, ga-disable, pixel consent revoke) and resumed on return.
 */
export function Analytics(): React.ReactElement | null {
  const pathname = usePathname();
  const allowed = isAnalyticsPath(pathname);

  // Tags are injected the first time an allowed page renders and never removed.
  const [armed, setArmed] = useState(allowed);
  if (allowed && !armed) setArmed(true);

  const seenAllowed = useRef(false);
  useEffect(() => {
    if (!allowed) {
      if (seenAllowed.current) pauseTracking();
      return;
    }
    // The tags count their own first page view; only later navigations need one.
    if (seenAllowed.current) resumeAndTrackPageView();
    seenAllowed.current = true;
  }, [allowed, pathname]);

  if (!armed) return null;
  if (!CLARITY_ID && !GA_ID && !META_PIXEL_ID) return null;

  return (
    <>
      {CLARITY_ID ? (
        <Script id="clarity-init" strategy="afterInteractive">
          {`(function(c,l,a,r,i,t,y){c[a]=c[a]||function(){(c[a].q=c[a].q||[]).push(arguments)};t=l.createElement(r);t.async=1;t.src="https://www.clarity.ms/tag/"+i;y=l.getElementsByTagName(r)[0];y.parentNode.insertBefore(t,y);})(window,document,"clarity","script",${JSON.stringify(CLARITY_ID)});`}
        </Script>
      ) : null}
      {GA_ID ? (
        <>
          <Script
            id="ga-src"
            src={`https://www.googletagmanager.com/gtag/js?id=${GA_ID}`}
            strategy="afterInteractive"
          />
          <Script id="ga-init" strategy="afterInteractive">
            {`window.dataLayer=window.dataLayer||[];window.gtag=window.gtag||function(){window.dataLayer.push(arguments)};gtag('js',new Date());gtag('config',${JSON.stringify(GA_ID)});`}
          </Script>
        </>
      ) : null}
      {META_PIXEL_ID ? (
        <Script id="meta-pixel-init" strategy="afterInteractive">
          {`!function(f,b,e,v,n,t,s){if(f.fbq)return;n=f.fbq=function(){n.callMethod?n.callMethod.apply(n,arguments):n.queue.push(arguments)};if(!f._fbq)f._fbq=n;n.push=n;n.loaded=!0;n.version='2.0';n.queue=[];t=b.createElement(e);t.async=!0;t.src=v;s=b.getElementsByTagName(e)[0];s.parentNode.insertBefore(t,s)}(window,document,'script','https://connect.facebook.net/en_US/fbevents.js');fbq('init',${JSON.stringify(META_PIXEL_ID)});fbq('track','PageView');`}
        </Script>
      ) : null}
    </>
  );
}
