-- 043 (renumbered from 042: P0-4's rate-limit migration is 042 and applies first).
-- Rollback: supabase/rollback/043_lectern_charge_race_and_scope.down.sql.
-- Job j-445eedaf, audit 2026-11-29 findings M6, M7 and the charge race.
--
-- Run first (read-only). If either returns rows, resolve them by hand before
-- applying, or the unique indexes below will fail to build:
--   select student_id, period, count(*) from lectern.registration_payments
--    where kind='registration' and status in ('pending','paid') and deleted_at is null
--    group by 1,2 having count(*) > 1;
--   select student_id, course_id, count(*) from lectern.registration_payments
--    where kind='course' and status in ('pending','paid') and deleted_at is null
--    group by 1,2 having count(*) > 1;

-- ── 1. Charge race: one in-flight-or-paid row per payer/period/course ────────
-- 018/036 only cover 'paid', so two concurrent submits both insert 'pending'
-- and both reach PayArc. runCharge() maps the resulting 23505 to a friendly
-- "already being processed" message BEFORE any card is charged.
create unique index if not exists registration_payments_one_open_reg
  on lectern.registration_payments (student_id, period)
  where kind = 'registration' and status in ('pending', 'paid') and deleted_at is null;

create unique index if not exists registration_payments_one_open_course
  on lectern.registration_payments (student_id, course_id)
  where kind = 'course' and status in ('pending', 'paid') and deleted_at is null;

-- ── 2. M7: instructors may not change admin-only columns via the API ─────────
-- courses_update (001) lets any course instructor update ANY column through
-- PostgREST; the app only gates these in server actions. Guard in a trigger so
-- direct API writes are covered. Service role / SQL console (auth.uid() null)
-- and admins pass.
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

drop trigger if exists courses_guard_admin_columns on lectern.courses;
create trigger courses_guard_admin_columns
  before update on lectern.courses
  for each row execute function lectern.guard_course_admin_columns();

-- pass_threshold_pct is instructor-editable by design (courses.ts), so it is
-- NOT guarded. enrollments.completed_at is stamped by instructors from the roster (ADR-005),
-- so it is deliberately NOT guarded here.

-- ── 3. M6: tenant-scope the applications/ storage policies ─────
-- Staff of tenant B can no longer read/write tenant A's applicant documents: the
-- applicant folder's owner must be a profile in the caller's tenant.
-- seminary/ policies (015) are deliberately NOT changed: the folder carries no tenant
-- id, so a "caller's tenant = caller's tenant" predicate would be a no-op and give
-- false assurance. Real seminary-file tenancy needs a tenant segment in the path.

-- applications/{userId}/…: owner OR staff, and staff only for applicants in
-- the staff member's own tenant.
drop policy if exists lectern_storage_applications_select on storage.objects;
create policy lectern_storage_applications_select on storage.objects for select
  to authenticated
  using (
    bucket_id = 'lectern'
    and (storage.foldername(name))[1] = 'applications'
    and (
      (storage.foldername(name))[2] = auth.uid()::text
      or (
        lectern.is_staff()
        and exists (select 1 from lectern.profiles p
                    where p.id::text = (storage.foldername(name))[2]
                      and p.tenant_id = lectern.current_tenant_id())
      )
    )
  );

drop policy if exists lectern_storage_applications_insert on storage.objects;
create policy lectern_storage_applications_insert on storage.objects for insert
  to authenticated
  with check (
    bucket_id = 'lectern'
    and (storage.foldername(name))[1] = 'applications'
    and (
      (storage.foldername(name))[2] = auth.uid()::text
      or (
        lectern.is_staff()
        and exists (select 1 from lectern.profiles p
                    where p.id::text = (storage.foldername(name))[2]
                      and p.tenant_id = lectern.current_tenant_id())
      )
    )
  );
