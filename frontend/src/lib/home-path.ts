/**
 * Where a signed-in user lands. Mentors have their own portal; everyone
 * else (founders and staff) uses the founder dashboard, which links on to
 * the admin center for staff.
 */
export function homePathFor(user?: { role?: string | null } | null): string {
  return user?.role === "mentor" ? "/mentor" : "/dashboard";
}
