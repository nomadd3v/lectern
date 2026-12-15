-- Rollback for 048_lectern_tiers_and_instalments.sql.
-- Recreating the 036/043 one-row-per-course indexes FAILS if any student already has two or
-- more instalment rows for a course. Resolve first (query below must return no rows); instalment
-- rows are payment history and are never deleted, so a rollback after instalments exist means
-- keeping the 048 indexes and only dropping the guards.
--   select student_id, course_id, count(*) from lectern.registration_payments
--    where kind='course' and status in ('pending','paid') and deleted_at is null
--    group by 1,2 having count(*) > 1;
begin;
set local lock_timeout = '5s';

drop trigger if exists enrollments_guard_tier on lectern.enrollments;
drop function if exists lectern.guard_enrollment_tier();
drop trigger if exists registration_payments_guard_insert on lectern.registration_payments;
drop function if exists lectern.guard_payment_insert();

-- Restore the 043 guard (no billing_enabled reference).
create or replace function lectern.guard_course_admin_columns() returns trigger
language plpgsql security invoker
set search_path = lectern, pg_temp
as $$
begin
  if auth.uid() is null or lectern.is_admin() then
    return new;
  end if;
  if new.course_fee_cents is distinct from old.course_fee_cents
     or new.instructor_id is distinct from old.instructor_id then
    raise exception 'only an admin can change a course fee or instructor'
      using errcode = '42501';
  end if;
  return new;
end;
$$;

drop index if exists lectern.registration_payments_one_open_course;
drop index if exists lectern.registration_payments_one_paid_course;
create unique index registration_payments_one_paid_course
  on lectern.registration_payments (student_id, course_id)
  where kind = 'course' and status = 'paid' and deleted_at is null;
create unique index registration_payments_one_open_course
  on lectern.registration_payments (student_id, course_id)
  where kind = 'course' and status in ('pending', 'paid') and deleted_at is null;

alter table lectern.courses drop column if exists billing_enabled;

alter table lectern.registration_payments
  drop constraint if exists registration_payments_plan_instalment_match,
  drop column if exists admin_fee_cents,
  drop column if exists lessons_through,
  drop column if exists instalment_no,
  drop column if exists plan,
  drop column if exists tier;

alter table lectern.enrollments drop column if exists tier;
commit;
