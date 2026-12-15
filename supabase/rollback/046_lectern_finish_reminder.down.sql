-- Rollback for 046_lectern_finish_reminder.sql. Removes the step-0 (finish reminder)
-- claims, then restores the 1-3 CHECK. Remove the finish-reminder cron first.
begin;
set local lock_timeout = '5s';
delete from lectern.drip_sends where step = 0;
alter table lectern.drip_sends drop constraint if exists drip_sends_step_check;
alter table lectern.drip_sends
  add constraint drip_sends_step_check check (step between 1 and 3);
commit;
