import { createClientFromRequest } from 'npm:@base44/sdk@0.8.54';

// Members-only org roster for internal pickers (rep, estimator, drawing approver).
// Callable by any authenticated user; the org comes from the caller, never the request.
// Returns display fields only: no account status, hire date, last login or 2FA data.
export default async function (req) {
  try {
    const base44 = createClientFromRequest(req);
    const user = await base44.auth.me().catch((e) => (e.status === 401 ? null : Promise.reject(e)));
    if (!user) return Response.json({ error: 'Unauthorized' }, { status: 401 });

    const organization_id = user.organization_id;
    if (!organization_id) {
      return Response.json({ error: 'No organization on your account' }, { status: 400 });
    }

    const result = await base44.asServiceRole.entities.User.filter({ organization_id }, 'full_name', 1000);
    const users = Array.isArray(result) ? result : (result?.items || []);

    const members = users.map((u) => ({
      user_id: u.id,
      full_name: u.full_name || '',
      email: u.email || '',
      roles: u.roles && u.roles.length ? u.roles : (u.role ? [u.role] : []),
    }));

    return Response.json({ members });
  } catch (error) {
    if (error.status === 429) {
      const { headers } = error.originalError?.response ?? error.response ?? error;
      return Response.json(
        { error: error.message },
        { status: 429, headers: { 'Retry-After': headers?.get?.('retry-after') ?? '60' } }
      );
    }
    return Response.json({ error: error.message }, { status: 500 });
  }
}