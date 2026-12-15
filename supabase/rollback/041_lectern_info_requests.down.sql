-- 041_lectern_info_requests DOWN (rollback). NOT in supabase/migrations/ on purpose.
-- DATA LOSS: every stored info request is discarded. Roll the code back first (the form
-- calls submit_info_request).
begin;
set local lock_timeout = '5s';

drop function if exists lectern.submit_info_request(text, text, text, text, boolean, text);
drop table if exists lectern.info_requests;

commit;
