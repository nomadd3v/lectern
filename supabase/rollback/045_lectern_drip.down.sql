-- Rollback for 045_lectern_drip.sql. DATA LOSS: send history and the unsubscribe list are
-- discarded. Turn DRIP_ENABLED off first, otherwise the next cron run emails people who had
-- already unsubscribed.
begin;
set local lock_timeout = '5s';
drop table if exists lectern.drip_sends;
drop table if exists lectern.email_suppressions;
commit;
