-- 016_lectern_announcements_deleted_course.sql
-- Found live minutes after 015 shipped: a course-scoped announcement outlives
-- its soft-deleted course — students were already blind (can_read_course is
-- false for deleted courses) but the staff catch-all branch surfaced orphans
-- on the dashboard feed. Deleted course locks its subtree everywhere else in
-- the app (soft_delete's is_course_instructor guard); make announcements
-- consistent: a course announcement is visible only while its course lives.

drop policy announcements_select on lectern.announcements;
create policy announcements_select on lectern.announcements for select
  using (
    deleted_at is null
    and (
      (course_id is null and (lectern.is_member() or lectern.is_staff()))
      or (
        course_id is not null
        and exists (
          select 1 from lectern.courses c
          where c.id = course_id and c.deleted_at is null
        )
        and (lectern.can_read_course(course_id) or lectern.is_staff())
      )
    )
  );
