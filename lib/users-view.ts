/** Pure list-splitting for /admin/users (archive view, migration 050). */

export type UserRow = {
  role: string;
  status: string;
  archived_at: string | null;
};

export type UsersView<T extends UserRow> = {
  pending: T[];
  rest: T[];
  archived: T[];
};

/**
 * Archived people leave the working lists entirely and show only in the Archived view.
 * Instructors only ever see students; only admins get the archived list (archive and
 * restore are admin-only).
 */
export function splitUsers<T extends UserRow>(all: T[], isAdmin: boolean): UsersView<T> {
  const visible = all.filter((u) => isAdmin || u.role === "student");
  const live = visible.filter((u) => !u.archived_at);
  return {
    pending: live.filter((u) => u.status === "pending"),
    rest: live.filter((u) => u.status !== "pending"),
    archived: isAdmin ? visible.filter((u) => u.archived_at) : [],
  };
}

/** `?view=archived` selects the archived list; anything else is the working lists. */
export function isArchivedView(view: string | string[] | undefined): boolean {
  return view === "archived";
}
