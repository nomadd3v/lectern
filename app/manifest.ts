import type { MetadataRoute } from "next";

/**
 * Web app manifest (served at /manifest.webmanifest; excluded from proxy.ts's
 * matcher so the browser's fetch is never bounced to /login). Makes the site
 * installable from the browser menu and tints the browser chrome the brand
 * purple. No service worker on purpose: this is a lead-gen site + LMS, nothing
 * needs to work offline.
 */
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "Example Seminary",
    short_name: "Example Seminary",
    description:
      "Example Seminary — graduate-level theological training in Anytown, SC. Apply online.",
    start_url: "/",
    display: "standalone",
    background_color: "#f7f6fb",
    theme_color: "#5b12f5",
    icons: [
      { src: "/brand/logo-128.png", sizes: "128x128", type: "image/png" },
      { src: "/brand/logo-512.png", sizes: "512x512", type: "image/png" },
      { src: "/brand/logo-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
  };
}
