import { createClientFromRequest } from 'npm:@base44/sdk@0.8.54';
import { syncAllEmailAccounts, syncEmailAccount, loadCustomerMap } from '../../shared/emailSync.js';

// Manual force-sync for conversation email accounts (the Refresh / "Sync now" button).
// The actual ingestion lives in shared/emailSync.js so the scheduled auto-sync
// (syncEmailInboxes) behaves exactly the same way.
// Body: { account_id?: string } — omit to sync every connected inbox in the org.
export default async function(req) {
  try {
    const base44 = createClientFromRequest(req);
    const user = await base44.auth.me().catch((e) => (e.status === 401 ? null : Promise.reject(e)));
    if (!user) return Response.json({ error: 'Unauthorized' }, { status: 401 });
    if (!user.organization_id) {
      return Response.json({ error: 'Your account is not linked to an organization.' }, { status: 403 });
    }

    const body = await req.json().catch(() => ({}));
    const { account_id } = body;

    if (account_id) {
      // Force-sync a single inbox (must belong to the caller's org).
      const account = await base44.asServiceRole.entities.EmailAccount
        .get(account_id)
        .catch((e) => (e.status === 404 ? null : Promise.reject(e)));
      if (!account || account.organization_id !== user.organization_id) {
        return Response.json({ error: 'Account not found' }, { status: 404 });
      }
      const clientId = Deno.env.get('GOOGLE_OAUTH_CLIENT_ID');
      const clientSecret = Deno.env.get('GOOGLE_OAUTH_CLIENT_SECRET');
      if (!clientId || !clientSecret) {
        return Response.json({ error: 'OAuth credentials not configured.' }, { status: 500 });
      }
      const emailToCustomer = await loadCustomerMap(base44, user.organization_id);
      try {
        const result = await syncEmailAccount(base44, account, { clientId, clientSecret, emailToCustomer });
        return Response.json({ ok: true, synced: result.synced, results: [result] });
      } catch (err) {
        await base44.asServiceRole.entities.EmailAccount.update(account.id, {
          sync_error: err.message,
        }).catch(() => {});
        return Response.json({ ok: false, synced: 0, error: err.message }, { status: 200 });
      }
    }

    const summary = await syncAllEmailAccounts(base44, { organizationId: user.organization_id });
    return Response.json({ ok: true, synced: summary.synced, results: summary.results, message: summary.message });
  } catch (error) {
    return Response.json({ error: error.message }, { status: 500 });
  }
}