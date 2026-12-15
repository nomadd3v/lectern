// Library module: index.
import "server-only";
import { signStreamToken, type StreamConfig } from "@/lib/video/cloudflare";
import { isCustomerCode, isVideoUid, streamEmbedUrl } from "@/lib/video/urls";

/**
 * Gated class video provider (ADR-025). Same shape as the host platform's media adapter
 * (copied, not imported). Host's `createDirectUpload` / `getAsset` / `ensureAsset`
 * are reserved for the later in-app attach/upload action and are deliberately absent.
 *
 * Mux fallback mapping: `kind: "mux"` would sign a playback JWT with the same
 * `signPlayback` contract and return a stream.mux.com embed; `assetId` = playback id.
 */
export type PlaybackGrant = { embedUrl: string; expiresAt: string };

export interface VideoProvider {
  readonly kind: "cloudflare-stream" | "mux" | "mock";
  signPlayback(p: { assetId: string; viewerId: string; ttlSeconds: number }): Promise<PlaybackGrant>;
}

function streamConfig(env: Record<string, string | undefined> = process.env): StreamConfig | null {
  const keyId = env.CF_STREAM_KEY_ID?.trim();
  const jwkBase64 = env.CF_STREAM_JWK?.trim();
  const customerCode = env.CF_STREAM_CUSTOMER_CODE?.trim();
  if (!keyId || !jwkBase64 || !customerCode) return null;
  if (!isCustomerCode(customerCode)) return null;
  return { keyId, jwkBase64, customerCode };
}

/** True only when all three env vars are present. Unset = the feature is inert. */
export function isStreamConfigured(): boolean {
  return streamConfig() !== null;
}

const mockProvider: VideoProvider = {
  kind: "mock",
  async signPlayback() {
    throw new Error("video provider not configured");
  },
};

export function createVideoProvider(): VideoProvider {
  const cfg = streamConfig();
  if (!cfg) return mockProvider;
  return {
    kind: "cloudflare-stream",
    async signPlayback({ assetId, ttlSeconds }) {
      if (!isVideoUid(assetId)) throw new Error("invalid video id");
      const { token, expiresAt } = signStreamToken(cfg, assetId, ttlSeconds);
      return { embedUrl: streamEmbedUrl(cfg.customerCode, token), expiresAt };
    },
  };
}
