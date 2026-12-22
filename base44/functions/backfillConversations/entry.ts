// backfillConversations — one-time (and safely re-runnable) migration to the canonical
// Conversation thread model:
//   1. link every thread to its customer when the number/email is on file
//   2. fold duplicate threads into one per contact (customer, else phone/email)
//   3. stamp CommMessage.conversation_id and CallLog.conversation_id on every row
//   4. rebuild each thread's last_activity_*, unread_count, has_* flags and star from its items
//
// Idempotent: re-running changes nothing once the data is canonical. Reports counts each step.
// Body: { organization_id? } — super admins may target one org or run every org.

import { createClientFromRequest } from 'npm:@base44/sdk@0.8.54';
import { normalizeE164 } from '../../shared/telnyx.ts';
import {
  resolveConversation,
  mergeConversations,
  identityOf,
  messagePreview,
  callPreview,
  messageTime,
  callTime,
  channelOfMessage,
} from '../../shared/conversations.ts';

const PAGE = 500;

async function loadAll(base44, entity, query) {
  const rows = [];
  let cursor = null;
  for (let i = 0; i < 40; i++) {
    const options = { limit: PAGE, ...(cursor ? { cursor } : {}) };
    const page = await base44.asServiceRole.entities[entity].filter(query, options);
    const items = Array.isArray(page) ? page : (page?.items || []);
    rows.push(...items);
    if (Array.isArray(page) || !page?.has_more || !page?.next_cursor) break;
    cursor = page.next_cursor;
  }
  return rows;
}

function stampOf(conv) {
  const value = conv.last_activity_at || conv.last_message_at || conv.created_date;
  const time = value ? new Date(value).getTime() : 0;
  return Number.isFinite(time) ? time : 0;
}

function phoneOf(conv) {
  const direct = normalizeE164(conv.contact_phone_e164 || '');
  if (direct) return direct;
  const identity = String(conv.contact_identity || '');
  if (identity && !identity.includes('@')) return normalizeE164(identity);
  return null;
}

function emailOf(conv) {
  const identity = String(conv.contact_identity || '');
  return identity.includes('@') ? identity.toLowerCase() : null;
}

// Mirrors the app's unread rule: an inbound item with no later outbound reply.
function isOutboundReply(item) {
  if (item.direction !== 'outbound') return false;
  if (item.kind === 'message' && ['draft', 'failed'].includes(item.status)) return false;
  return true;
}

function countUnread(items) {
  let count = 0;
  items.forEach((item, index) => {
    if (item.direction !== 'inbound') return;
    if (item.kind === 'call' && !['missed', 'voicemail'].includes(item.status)) return;
    if (!items.slice(index + 1).some(isOutboundReply)) count++;
  });
  return count;
}

export default async function (req) {
  try {
    const base44 = createClientFromRequest(req);
    const user = await base44.auth.me().catch((e) => (e.status === 401 ? null : Promise.reject(e)));
    if (!user) return Response.json({ error: 'Unauthorized' }, { status: 401 });

    const roles = [user.role, ...(user.roles || [])].filter(Boolean).map((r) => String(r).toLowerCase());
    const isSuper = roles.includes('super_admin');
    const body = await req.json().catch(() => ({}));
    const organization_id = isSuper ? (body.organization_id || null) : user.organization_id;
    if (!organization_id && !isSuper) {
      return Response.json({ error: 'No organization on this user' }, { status: 400 });
    }
    const scope = organization_id ? { organization_id } : {};
    const report = {};

    // ── Load ────────────────────────────────────────────────────────────────
    const customers = await loadAll(base44, 'Customer', scope);
    const phoneIndex = await loadAll(base44, 'ContactPhoneIndex', scope);
    const messages = await loadAll(base44, 'CommMessage', scope);
    const calls = await loadAll(base44, 'CallLog', scope);

    const customerById = new Map();
    const byPhone = new Map();
    const byEmail = new Map();

    for (const c of customers) {
      customerById.set(c.id, c);
      const phones = [c.phone_e164, c.phone, ...(c.contacts || []).flatMap((k) => [k?.phone_e164, k?.phone])];
      for (const raw of phones) {
        const e164 = normalizeE164(raw || '');
        if (e164 && !byPhone.has(e164)) byPhone.set(e164, c);
      }
      const emails = [c.email, ...(c.contacts || []).map((k) => k?.email)];
      for (const raw of emails) {
        const email = String(raw || '').trim().toLowerCase();
        if (email && !byEmail.has(email)) byEmail.set(email, c);
      }
    }
    for (const row of phoneIndex) {
      const customer = row.customer_id ? customerById.get(row.customer_id) : null;
      if (customer && row.phone_e164 && !byPhone.has(row.phone_e164)) byPhone.set(row.phone_e164, customer);
    }

    const customerFor = ({ phone, email }) =>
      (phone && byPhone.get(phone)) || (email && byEmail.get(email)) || null;

    // ── 1. Link threads to their customer ───────────────────────────────────
    let linked = 0;
    let conversations = await loadAll(base44, 'Conversation', scope);
    report.conversations_before = conversations.length;

    const linkPatches = [];
    for (const conv of conversations) {
      if (conv.customer_id) continue;
      const match = customerFor({ phone: phoneOf(conv), email: emailOf(conv) });
      if (!match) continue;
      linkPatches.push({
        id: conv.id,
        customer_id: match.id,
        contact_name: conv.contact_name || match.name || null,
      });
    }
    for (let i = 0; i < linkPatches.length; i += PAGE) {
      const chunk = linkPatches.slice(i, i + PAGE);
      await base44.asServiceRole.entities.Conversation.bulkUpdate(chunk);
      linked += chunk.length;
    }
    report.linked_to_customer = linked;

    // ── 2. Fold duplicates into one thread per contact ──────────────────────
    conversations = await loadAll(base44, 'Conversation', scope);
    const keyOf = (conv) => {
      if (conv.customer_id) return `c|${conv.organization_id}|${conv.customer_id}`;
      const identity = identityOf({ phone: phoneOf(conv), email: emailOf(conv) });
      return identity ? `i|${conv.organization_id}|${identity}` : `x|${conv.id}`;
    };

    const groups = new Map();
    for (const conv of conversations) {
      const key = keyOf(conv);
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push(conv);
    }

    let merged = 0;
    for (const group of groups.values()) {
      if (group.length < 2) continue;
      const ordered = group.slice().sort((a, b) => stampOf(b) - stampOf(a));
      let target = ordered[0];
      for (const source of ordered.slice(1)) {
        target = await mergeConversations(base44, { source, target });
        merged++;
      }
    }
    report.merged_duplicate_threads = merged;

    // ── 3. Stamp conversation_id on every message and call ──────────────────
    conversations = await loadAll(base44, 'Conversation', scope);
    const threadCache = new Map();
    for (const conv of conversations) threadCache.set(keyOf(conv), conv);

    const threadFor = async ({ organization_id: orgId, customerId, phone, email, contactName }) => {
      const match = customerId ? customerById.get(customerId) : null;
      const resolvedCustomer = customerId || customerFor({ phone, email })?.id || null;
      const key = resolvedCustomer
        ? `c|${orgId}|${resolvedCustomer}`
        : (identityOf({ phone, email }) ? `i|${orgId}|${identityOf({ phone, email })}` : null);
      if (key && threadCache.has(key)) return threadCache.get(key);

      const conv = await resolveConversation(base44, {
        organization_id: orgId,
        customer_id: resolvedCustomer,
        phone,
        email,
        contact_name: contactName || match?.name || null,
      });
      if (conv.customer_id) threadCache.set(`c|${orgId}|${conv.customer_id}`, conv);
      if (conv.contact_identity) threadCache.set(`i|${orgId}|${conv.contact_identity}`, conv);
      return conv;
    };

    let messagesUpdated = 0;
    const messagePatches = [];
    for (const m of messages) {
      const outbound = m.direction !== 'inbound';
      const phone = normalizeE164(outbound ? (m.to_phone || '') : (m.from_phone || ''));
      const email = m.channel === 'Email'
        ? String((outbound ? m.to_email : m.from_email) || '').trim().toLowerCase() || null
        : null;
      const conv = await threadFor({
        organization_id: m.organization_id,
        customerId: m.customer_id || null,
        phone,
        email,
        contactName: m.customer_name || m.from_name || m.to_name || null,
      });
      const patch = { id: m.id, conversation_id: conv.id };
      if (!m.customer_id && conv.customer_id) patch.customer_id = conv.customer_id;
      if (m.conversation_id !== conv.id || patch.customer_id) messagePatches.push(patch);
    }
    for (let i = 0; i < messagePatches.length; i += PAGE) {
      const chunk = messagePatches.slice(i, i + PAGE);
      await base44.asServiceRole.entities.CommMessage.bulkUpdate(chunk);
      messagesUpdated += chunk.length;
    }
    report.messages_updated = messagesUpdated;

    let callsUpdated = 0;
    const callPatches = [];
    for (const c of calls) {
      const outbound = c.direction !== 'inbound';
      const phone = normalizeE164(outbound ? (c.to_e164 || '') : (c.from_e164 || ''));
      const conv = await threadFor({
        organization_id: c.organization_id,
        customerId: c.customer_id || null,
        phone,
        email: null,
        contactName: null,
      });
      const patch = { id: c.id, conversation_id: conv.id };
      if (!c.customer_id && conv.customer_id) patch.customer_id = conv.customer_id;
      if (c.conversation_id !== conv.id || patch.customer_id) callPatches.push(patch);
    }
    for (let i = 0; i < callPatches.length; i += PAGE) {
      const chunk = callPatches.slice(i, i + PAGE);
      await base44.asServiceRole.entities.CallLog.bulkUpdate(chunk);
      callsUpdated += chunk.length;
    }
    report.calls_updated = callsUpdated;

    // ── 4. Rebuild each thread from its items ───────────────────────────────
    const freshMessages = await loadAll(base44, 'CommMessage', scope);
    const freshCalls = await loadAll(base44, 'CallLog', scope);
    conversations = await loadAll(base44, 'Conversation', scope);

    const itemsByThread = new Map();
    const addItem = (item) => {
      if (!item.conv) return;
      if (!itemsByThread.has(item.conv)) itemsByThread.set(item.conv, []);
      itemsByThread.get(item.conv).push(item);
    };

    for (const m of freshMessages) {
      if (m.status === 'draft') continue;               // a draft is not activity on the thread
      addItem({
        kind: 'message',
        conv: m.conversation_id,
        at: messageTime(m),
        direction: m.direction === 'inbound' ? 'inbound' : 'outbound',
        status: m.status,
        raw: m,
      });
    }
    for (const c of freshCalls) {
      addItem({
        kind: 'call',
        conv: c.conversation_id,
        at: callTime(c),
        direction: c.direction === 'inbound' ? 'inbound' : 'outbound',
        status: c.status,
        raw: c,
      });
    }
    for (const list of itemsByThread.values()) {
      list.sort((a, b) => new Date(a.at).getTime() - new Date(b.at).getTime());
    }

    let threadsRebuilt = 0;
    const threadPatches = [];
    for (const conv of conversations) {
      const own = itemsByThread.get(conv.id) || [];
      const last = own[own.length - 1];
      const customer = conv.customer_id ? customerById.get(conv.customer_id) : null;

      const patch = {
        id: conv.id,
        has_sms: own.some((i) => i.kind === 'message' && i.raw.channel !== 'Email'),
        has_email: own.some((i) => i.kind === 'message' && i.raw.channel === 'Email'),
        has_calls: own.some((i) => i.kind === 'call'),
        // Recompute only when the thread has no counter yet: a re-run must never resurrect an
        // unread badge a user already cleared by opening the thread.
        unread_count: typeof conv.unread_count === 'number' ? conv.unread_count : countUnread(own),
        is_starred: !!conv.is_starred || !!customer?.is_starred,
      };

      if (last) {
        patch.last_activity_at = last.at;
        patch.last_activity_channel = last.kind === 'call' ? 'Call' : channelOfMessage(last.raw);
        patch.last_activity_preview = last.kind === 'call' ? callPreview(last.raw) : messagePreview(last.raw);
        patch.last_activity_direction = last.direction;
        // Deprecated mirrors.
        patch.last_message_at = last.at;
        patch.last_message_preview = patch.last_activity_preview;
        if (last.raw.job_number) patch.job_number = last.raw.job_number;
        if (last.raw.job_name) patch.job_name = last.raw.job_name;
      }

      if (!conv.contact_identity) {
        const identity = identityOf({ phone: phoneOf(conv), email: emailOf(conv) });
        if (identity) patch.contact_identity = identity;
      }
      if (!conv.contact_phone_e164 && phoneOf(conv)) patch.contact_phone_e164 = phoneOf(conv);

      threadPatches.push(patch);
    }
    for (let i = 0; i < threadPatches.length; i += PAGE) {
      const chunk = threadPatches.slice(i, i + PAGE);
      await base44.asServiceRole.entities.Conversation.bulkUpdate(chunk);
      threadsRebuilt += chunk.length;
    }
    report.threads_rebuilt = threadsRebuilt;

    // ── 5. Final counts ─────────────────────────────────────────────────────
    const finalMessages = await loadAll(base44, 'CommMessage', scope);
    const finalCalls = await loadAll(base44, 'CallLog', scope);
    const finalConversations = await loadAll(base44, 'Conversation', scope);
    const unlinked = finalMessages.filter((m) => !m.conversation_id).length
      + finalCalls.filter((c) => !c.conversation_id).length;

    const perCustomer = new Map();
    for (const conv of finalConversations) {
      if (!conv.customer_id) continue;
      const key = `${conv.organization_id}|${conv.customer_id}`;
      perCustomer.set(key, (perCustomer.get(key) || 0) + 1);
    }
    const duplicateCustomers = [...perCustomer.values()].filter((n) => n > 1).length;

    report.conversations_after = finalConversations.length;
    report.items_without_conversation_id = unlinked;
    report.customers_with_more_than_one_thread = duplicateCustomers;
    report.threads_without_activity = finalConversations.filter((c) => !c.last_activity_at).length;

    return Response.json({ ok: true, organization_id: organization_id || 'all', report });
  } catch (error) {
    return Response.json({ error: error.message }, { status: 500 });
  }
}