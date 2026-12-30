import { useQuery } from "@tanstack/react-query";
import { toast } from "sonner";
import { base44 } from "@/api/base44Client";
import { useAuth } from "@/lib/AuthContext";

/**
 * Loads the caller's organization members through the getOrgMembers function,
 * a scoped members-only read that works for every role. The User entity stays
 * closed to non-admins, so it is never listed directly here.
 *
 * Employees are still loaded, but only to resolve a person's real name
 * (e.g. "Dawson Hone") when their login has no full_name.
 */
export function useOrgUsers() {
  const { isAuthenticated } = useAuth();

  const { data: members = [], error, isError } = useQuery({
    queryKey: ["users"],
    queryFn: async () => {
      try {
        const res = await base44.functions.invoke("getOrgMembers", {});
        return res.data?.members || [];
      } catch (e) {
        toast.error("Couldn't load your team", {
          description: e?.response?.data?.error || e?.message,
        });
        throw e;
      }
    },
    enabled: isAuthenticated,
    retry: false,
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

  const users = members.map(m => ({
    id: m.user_id,
    full_name: m.full_name || "",
    email: m.email || "",
    role: (m.roles && m.roles[0]) || "",
    roles: m.roles || [],
    displayName: empByUserId[m.user_id] || m.full_name || m.email,
  }));

  return { users, employees, error, isError };
}

/**
 * Resolves a single user's display name from the enriched users list.
 */
export function resolveUserDisplayName(userId, users) {
  const u = users.find(x => x.id === userId);
  return u?.displayName || u?.full_name || u?.email || "Unassigned";
}