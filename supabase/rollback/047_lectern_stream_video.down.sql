-- Rollback for 047_lectern_stream_video.sql. Drops the column (and its check).
-- Clear lessons.stream_video_uid first if you need the values kept elsewhere.
begin;
set local lock_timeout = '5s';
alter table lectern.lessons drop constraint if exists lessons_stream_video_uid_check;
alter table lectern.lessons drop column if exists stream_video_uid;
commit;
