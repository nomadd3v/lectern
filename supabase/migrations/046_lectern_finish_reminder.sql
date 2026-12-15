-- 046_lectern_finish_reminder.sql
-- Same-day "finish your application" reminder. It reuses drip_sends as
-- its idempotency guard with step 0, so the step CHECK widens from 1-3 to 0-3. Step 0 is only
-- ever written for lead_kind 'application'. Nothing else changes: no new table, no policy,
-- no grant (ADR-002 posture of 045 is untouched).
begin;
set local lock_timeout = '5s';
alter table lectern.drip_sends drop constraint if exists drip_sends_step_check;
alter table lectern.drip_sends
  add constraint drip_sends_step_check check (step between 0 and 3);
commit;
