// Shared Gmail → CommMessage ingestion.
//
// Both entry points use this so they behave identically:
//   - syncConversationEmails  → the manual Refresh / "Sync now" button (force sync)
//   - syncEmailInboxes        → the scheduled auto-sync workflow
//
// The sync is incremental: each EmailAccount keeps sync_history_id (Gmail historyId)
// and only messages added since that cursor are fetched. When Gmail has expired the
// cursor (~1 week) we fall back to the last day of mail and reset the cursor.
//
// FUTURE UPGRADE PATH: Gmail push notifications (users.watch() + Google Cloud Pub/Sub)
// would deliver new mail instantly instead of polling on a schedule. Not built yet.

import {
  ensureValidToken,
  getGmailMessage,
  getGmailProfile,
  listGmailHistory,
  listGmailMessages,
  parseMessageHeaders,
  extractEmails,
  extractDisplayName,
  extractMessageBody,
} from './gmail.js';
import { recordActivity, messagePreview, threadJobFields } from './conversations.ts';
import { bulkHintReason } from './bulkHint.js';

const BATCH_SIZE = 6;
const FALLBACK_WINDOW_MS = 24 * 60 * 60 * 1000;
// Long quoted threads blow past the entity field limit, so keep the stored body bounded.
const MAX_BODY_CHARS = 10000;

// Email address → Customer lookup for one organization.
export async function loadCustomerMap(base44, organizationId) {
  const { items } = await base44.asServiceRole.entities.Customer.filter(
    { organization_id: organizationId },
    { limit: 500 }
  );
  const map = {};
  for (const c of items || []) {
    for (const email of [c.email, c.job_contact_email, c.billing_contact_email]) {
      if (email) map[email.toLowerCase().trim()] = c;
    }
  }
  return map;
}

// Thread bookkeeping (last activity, unread, channel flags) lives in shared/conversations.ts.
// Bulk-mail triage hint (never auto-hides a thread) lives in shared/bulkHint.js.

// Store one Gmail message as a CommMessage. Returns the created record, or null if skipped.
async function storeMessage(base44, { msg, account, organizationId, emailToCustomer }) {
  const headers = parseMessageHeaders(msg.payload?.headers);
  const fromEmails = extractEmails(headers.from);
  const toEmails = extractEmails(headers.to);
  const allEmails = [...fromEmails, ...toEmails];

  let matchedCustomer = null;
  for (const email of allEmails) {
    if (emailToCustomer[email]) {
      matchedCustomer = emailToCustomer[email];
      break;
    }
  }

  const accountEmail = (account.email || '').toLowerCase();
  const isFromOurAccount = fromEmails.includes(accountEmail);
  const isToOurAccount = toEmails.includes(accountEmail);
  if (!matchedCustomer && !isFromOurAccount && !isToOurAccount) return null;

  const direction = isFromOurAccount ? 'outbound' : 'inbound';

  let bodyText = extractMessageBody(msg.payload) || msg.snippet || '';
  if (bodyText.length > MAX_BODY_CHARS) {
    bodyText = bodyText.slice(0, MAX_BODY_CHARS) + '\n\n[…message truncated]';
  }

  const otherEmails = direction === 'outbound' ? toEmails : fromEmails;
  const otherEmail = otherEmails[0] || '';
  const otherName = direction === 'outbound'
    ? extractDisplayName(headers.to)
    : extractDisplayName(headers.from);

  const sentAt = headers.date
    ? new Date(headers.date).toISOString()
    : new Date(parseInt(msg.internalDate)).toISOString();

  // Resolve-or-create the contact's canonical thread, then stamp the message with it.
  const conversation = await recordActivity(base44, {
    organization_id: organizationId,
    customer_id: matchedCustomer?.id || null,
    email: otherEmail || null,
    contact_name: matchedCustomer?.name || otherName || null,
    channel: 'Email',
    direction,
    at: sentAt,
    preview: messagePreview({ body: bodyText, subject: headers.subject, channel: 'Email' }),
    incrementUnread: direction === 'inbound',
  });

  // Triage hint only: tag the thread, never move or hide it.
  if (direction === 'inbound' && !conversation.bulk_hint) {
    const reason = bulkHintReason(headers, fromEmails[0]);
    if (reason) {
      await base44.asServiceRole.entities.Conversation.update(conversation.id, {
        bulk_hint: true,
        bulk_hint_reason: reason,
      });
    }
  }

  // Inbound mail carries no job signal: use the thread's job, else the customer's sole active
  // job. Outbound mail synced from the inbox is left unlinked.
  const job = direction === 'inbound'
    ? await threadJobFields(base44, conversation)
    : { job_id: null, job_number: null, job_name: null };

  const record = await base44.asServiceRole.entities.CommMessage.create({
    organization_id: organizationId,
    conversation_id: conversation.id,
    customer_id: matchedCustomer?.id || conversation.customer_id || null,
    customer_name: matchedCustomer?.name || null,
    job_id: job.job_id,
    job_number: job.job_number,
    job_name: job.job_name,
    channel: 'Email',
    direction,
    status: 'sent',
    from_name: direction === 'outbound' ? account.display_name : (extractDisplayName(headers.from) || otherName),
    from_email: fromEmails[0] || account.email,
    to_name: direction === 'outbound' ? (extractDisplayName(headers.to) || otherName) : account.display_name,
    to_email: toEmails[0] || otherEmail,
    subject: headers.subject || '(no subject)',
    body: bodyText,
    sent_at: sentAt,
    gmail_message_id: msg.id,
    gmail_thread_id: msg.threadId || null,
    email_account_id: account.id,
  });

  return record;
}

// Sync one EmailAccount. Returns { account, synced, ok, error? }.
export async function syncEmailAccount(base44, account, { clientId, clientSecret, emailToCustomer }) {
  const organizationId = account.organization_id;
  const customerMap = emailToCustomer || await loadCustomerMap(base44, organizationId);

  const tokenInfo = await ensureValidToken(account, clientId, clientSecret);
  if (tokenInfo.access_token !== account.access_token && tokenInfo.expiry) {
    await base44.asServiceRole.entities.EmailAccount.update(account.id, {
      access_token: tokenInfo.access_token,
      token_expiry: tokenInfo.expiry,
    });
  }
  const token = tokenInfo.access_token;

  // ── Work out which messages are new ──────────────────────────────────────
  let candidateIds = [];
  let nextHistoryId = account.sync_history_id || null;

  if (account.sync_history_id) {
    const history = await listGmailHistory(token, account.sync_history_id);
    if (history.expired) {
      // Cursor too old for Gmail — re-scan the last day and re-baseline.
      const profile = await getGmailProfile(token);
      candidateIds = (await listGmailMessages(token, Date.now() - FALLBACK_WINDOW_MS)).map(m => m.id);
      nextHistoryId = profile.historyId || null;
    } else {
      candidateIds = history.messageIds;
      nextHistoryId = history.historyId || account.sync_history_id;
    }
  } else {
    // First sync for this inbox: baseline the cursor, ingest the last day.
    const profile = await getGmailProfile(token);
    candidateIds = (await listGmailMessages(token, Date.now() - FALLBACK_WINDOW_MS)).map(m => m.id);
    nextHistoryId = profile.historyId || null;
  }

  // ── Dedupe by Gmail message id ───────────────────────────────────────────
  const knownIds = new Set();
  for (let i = 0; i < candidateIds.length; i += 100) {
    const chunk = candidateIds.slice(i, i + 100);
    const { items } = await base44.asServiceRole.entities.CommMessage.filter(
      { organization_id: organizationId, gmail_message_id: { $in: chunk } },
      { limit: 100 }
    );
    (items || []).forEach(m => knownIds.add(m.gmail_message_id));
  }
  const newIds = candidateIds.filter(id => !knownIds.has(id));

  // ── Fetch + store new messages in small batches ──────────────────────────
  let synced = 0;
  let failed = 0;
  for (let i = 0; i < newIds.length; i += BATCH_SIZE) {
    const batch = newIds.slice(i, i + BATCH_SIZE);
    const settled = await Promise.allSettled(
      batch.map(id => getGmailMessage(token, id))
    );
    for (const result of settled) {
      if (result.status !== 'fulfilled') { failed++; continue; }
      try {
        const created = await storeMessage(base44, {
          msg: result.value,
          account,
          organizationId,
          emailToCustomer: customerMap,
        });
        if (created) synced++;
      } catch (err) {
        failed++;
        console.error(`Failed to store message ${result.value.id}: ${err.message}`);
      }
    }
  }

  // If a message could not be stored, hold the cursor so the next run retries it
  // instead of skipping past it. Dedupe keeps already-stored mail out.
  const cursor = failed > 0 ? (account.sync_history_id || null) : nextHistoryId;

  await base44.asServiceRole.entities.EmailAccount.update(account.id, {
    sync_history_id: cursor,
    last_sync_at: new Date().toISOString(),
    sync_error: failed > 0 ? `${failed} message(s) could not be stored — will retry` : null,
  });

  return { account: account.email, synced, ok: true };
}

// Sync every connected inbox (optionally limited to one organization).
export async function syncAllEmailAccounts(base44, { organizationId } = {}) {
  const clientId = Deno.env.get('GOOGLE_OAUTH_CLIENT_ID');
  const clientSecret = Deno.env.get('GOOGLE_OAUTH_CLIENT_SECRET');
  if (!clientId || !clientSecret) {
    throw new Error('OAuth credentials not configured.');
  }

  const query = { status: 'connected' };
  if (organizationId) query.organization_id = organizationId;

  const { items: accounts } = await base44.asServiceRole.entities.EmailAccount.filter(
    query,
    { limit: 100 }
  );

  if (!accounts || accounts.length === 0) {
    return { synced: 0, results: [], message: 'No connected accounts to sync.' };
  }

  const customerCache = {};
  let totalSynced = 0;
  const results = [];

  for (const account of accounts) {
    try {
      if (!customerCache[account.organization_id]) {
        customerCache[account.organization_id] = await loadCustomerMap(base44, account.organization_id);
      }
      const result = await syncEmailAccount(base44, account, {
        clientId,
        clientSecret,
        emailToCustomer: customerCache[account.organization_id],
      });
      totalSynced += result.synced;
      results.push(result);
    } catch (err) {
      await base44.asServiceRole.entities.EmailAccount.update(account.id, {
        sync_error: err.message,
      }).catch(() => {});
      results.push({ account: account.email, synced: 0, ok: false, error: err.message });
    }
  }

  return { synced: totalSynced, results };
}