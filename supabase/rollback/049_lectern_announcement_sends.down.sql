-- Rollback for 049: drops the announcement send log (loses the record of who was mailed).
drop table if exists lectern.announcement_sends;
