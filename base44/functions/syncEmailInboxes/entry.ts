import { createClientFromRequest } from 'npm:@base44/sdk@0.8.54';
import { syncAllEmailAccounts } from '../../shared/emailSync.js';

// Scheduled auto-sync: pulls new mail from every connected conversation inbox
// (shared estimates@ / info@ and any enabled personal inbox) on a timer, so new
// email shows up in Conversations without anyone pressing Refresh.
//
// Runs from the "Email Inbox Auto-Sync" workflow (every 5 minutes — the platform
// minimum). Uses the same shared ingestion as the manual Refresh button.
export default async function(req) {
  try {
    const base44 = createClientFromRequest(req);
    const user = await base44.auth.me().catch((e) => (e.status === 401 ? null : Promise.reject(e)));
    if (!user) return Response.json({ error: 'Unauthorized' }, { status: 401 });

    const roles = [user.role, ...(user.roles || [])].filter(Boolean).map(r => String(r).toLowerCase());
    if (!roles.some(r => ['admin', 'owner', 'super_admin'].includes(r))) {
      console.log(`[syncEmailInboxes] forbidden for roles: ${roles.join(',') || 'none'}`);
      return Response.json({ error: 'Forbidden' }, { status: 403 });
    }

    const summary = await syncAllEmailAccounts(base44);
    return Response.json({
      ok: true,
      synced: summary.synced,
      results: summary.results,
      message: summary.message,
    });
  } catch (error) {
    return Response.json({ error: error.message }, { status: 500 });
  }
}