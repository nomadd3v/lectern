-- Rollback for 044_lectern_rolling_starts.sql (drops the pacing columns; their
-- check constraints go with them).
alter table lectern.enrollments drop column if exists pace, drop column if exists start_on;
