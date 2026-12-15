-- 047_lectern_stream_video.sql
-- Gated on-demand class video (a design note (not included), ADR-025).
--
--   lessons.stream_video_uid  -- Cloudflare Stream video uid (or a Mux playback id); null = none
--
-- Additive only. One nullable column on an existing table, so the existing RLS
-- policies, grants and the ADR-002 delete posture apply unchanged. recording_url
-- stays and remains the fallback. The uid alone plays nothing: playback needs a
-- short-lived per-viewer signed token minted by the server (lib/video/playback.ts).
-- The check is loose on purpose (16-64 alphanumerics) so a Mux playback id also fits.
-- Clearing a video is an UPDATE to null.

alter table lectern.lessons
  add column stream_video_uid text,
  add constraint lessons_stream_video_uid_check
    check (stream_video_uid is null or stream_video_uid ~ '^[A-Za-z0-9]{16,64}$');
