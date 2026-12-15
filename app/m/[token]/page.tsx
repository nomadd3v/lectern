import { MobileUploader } from "@/components/mobile-uploader";

/**
 * Public phone-side page for the QR upload hand-off (ADR-013). No auth — the
 * anonymous phone presents the HMAC `token` (path param) to the mint endpoint,
 * which verifies it server-side. `/m` is allowlisted in proxy.ts.
 */
export const metadata = {
  title: "Upload",
  robots: { index: false, follow: false },
};

export default async function MobileUploadPage({
  params,
}: {
  params: Promise<{ token: string }>;
}): Promise<React.ReactElement> {
  const { token } = await params;
  return <MobileUploader token={decodeURIComponent(token)} />;
}
