-- 029_lectern_staff_feedback_insert.sql
-- The help/feedback FAB is now mounted for ALL staff (instructors got the tour
-- with the staff-admissions rollout) — let instructors file feedback too.
-- Reading feedback stays admin-only (it may name people/issues).

drop policy feedback_insert on lectern.feedback;
create policy feedback_insert on lectern.feedback
  for insert with check (author_id = auth.uid() and lectern.is_staff());
