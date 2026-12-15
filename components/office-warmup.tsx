import { preconnect, prefetchDNS } from "react-dom";

/**
 * Warm the connections the file viewer will need, on pages that LIST Office
 * files, so the click doesn't pay DNS + TLS first. Call `warmOfficeViewer()` from a server component, or render `<OfficeWarmup />`; renders nothing; React
 * hoists the hints into <head>.
 */
export function warmOfficeViewer(): void {
  preconnect("https://view.officeapps.live.com");
  prefetchDNS("https://view.officeapps.live.com");
  const supabase = process.env.NEXT_PUBLIC_SUPABASE_URL;
  if (supabase) preconnect(new URL(supabase).origin);
}

export function OfficeWarmup(): null {
  warmOfficeViewer();
  return null;
}
