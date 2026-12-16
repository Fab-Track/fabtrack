import { useQuery } from "@tanstack/react-query";
import { base44 } from "@/api/base44Client";
import { useAuth } from "@/lib/AuthContext";

/**
 * Loads org Users and Employees, and returns Users enriched with a `displayName`
 * that prefers full_name, falls back to the linked Employee's name, then email.
 *
 * This ensures internal employee dropdowns always show the person's real name
 * (e.g. "Dawson Hone") instead of their login email when full_name is empty.
 */
export function useOrgUsers() {
  const { isAuthenticated } = useAuth();
  // Never ask for Users before a session exists — the request would 401.
  const { data: directUsers = [] } = useQuery({
    queryKey: ["users"],
    queryFn: () => base44.entities.User.list("full_name", 200),
    enabled: isAuthenticated,
  });
  const { data: employees = [] } = useQuery({
    queryKey: ["employees"],
    queryFn: () => base44.entities.Employee.list("name", 200),
    enabled: isAuthenticated,
  });

  const empByUserId = {};
  for (const emp of employees) {
    if (emp.user_id) empByUserId[emp.user_id] = emp.name;
  }

  // Listing Users directly can come back empty for app roles the platform does
  // not treat as admins. Staff records carry the same user_id, so they are used
  // as the roster in that case and internal pickers are never blank.
  let users = directUsers;
  if (!users.length) {
    const seen = new Set();
    users = [];
    for (const emp of employees) {
      if (!emp.user_id || seen.has(emp.user_id)) continue;
      seen.add(emp.user_id);
      users.push({
        id: emp.user_id,
        full_name: emp.name || emp.email || "",
        email: emp.email || "",
        role: emp.role || "",
        roles: emp.role ? [emp.role] : [],
        organization_id: emp.organization_id,
      });
    }
  }

  const enriched = users.map(u => ({
    ...u,
    displayName: empByUserId[u.id] || u.full_name || u.email,
  }));

  return { users: enriched, employees };
}

/**
 * Resolves a single user's display name from the enriched users list.
 */
export function resolveUserDisplayName(userId, users) {
  const u = users.find(x => x.id === userId);
  return u?.displayName || u?.full_name || u?.email || "Unassigned";
}