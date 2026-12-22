// Canonical Conversation maintenance — ONE thread per contact.
//
// Key: the CUSTOMER when known (exactly one Conversation per organization_id + customer_id),
// else the contact's identity: the E.164 phone (SMS/calls) or the email address (email).
//
// Every service-role writer of CommMessage / CallLog calls recordActivity(), so a thread
// carries its own last_activity_* / unread_count / has_* flags and the left list never has to
// recompute anything across items. All writes here are service-role (RLS denies client writes).

const PREVIEW_CHARS = 160;
const PAGE = 500;

export function rowsOf(page) {
  if (Array.isArray(page)) return page;
  return page?.items || [];
}

export function normalizeEmail(email) {
  const value = typeof email === "string" ? email.trim().toLowerCase() : "";
  return value || null;
}

// The thread's identity when no customer is linked: phone first, then email.
export function identityOf({ phone, email } = {}) {
  const p = typeof phone === "string" ? phone.trim() : "";
  if (p) return p;
  return normalizeEmail(email);
}

export function durationText(seconds) {
  const total = Math.round(Number(seconds) || 0);
  if (total <= 0) return "";
  const m = Math.floor(total / 60);
  const s = total % 60;
  return `${m}:${String(s).padStart(2, "0")}`;
}

// Left-list snippet for a call.
export function callPreview(log) {
  if (!log) return "";
  const dur = durationText(log.duration_seconds);
  if (log.status === "missed") return "Missed call";
  if (log.status === "voicemail") return dur ? `Voicemail - ${dur}` : "Voicemail";
  const dir = log.direction === "inbound" ? "Incoming call" : "Outgoing call";
  return dur ? `${dir} - ${dur}` : dir;
}

// Left-list snippet for a message.
export function messagePreview(msg) {
  const body = String(msg?.body || "").replace(/\s+/g, " ").trim();
  if (body) return body.slice(0, PREVIEW_CHARS);
  const subject = String(msg?.subject || "").trim();
  if (subject) return subject.slice(0, PREVIEW_CHARS);
  if (msg?.channel === "Email") return "(no subject)";
  return (msg?.attachments || []).length ? "[MMS]" : "";
}

// SMS channel for the thread model: MMS rides SMS.
export function channelOfMessage(msg) {
  return msg?.channel === "Email" ? "Email" : "SMS";
}

export function messageTime(msg) {
  return msg?.sent_at || msg?.created_date || new Date().toISOString();
}

export function callTime(log) {
  return log?.started_at || log?.created_date || new Date().toISOString();
}

function newestFirst(a, b) {
  return String(b || "").localeCompare(String(a || ""));
}

// The job context stamped on a message/call and kept as the thread's primary job.
export function jobFields(job) {
  if (!job?.id) return { job_id: null, job_number: null, job_name: null };
  return {
    job_id: job.id,
    job_number: job.job_number || null,
    job_name: job.job_name || null,
  };
}

// The customer's single active job — null when there are none or several (never guess).
export async function soleActiveJob(base44, { organization_id, customer_id }) {
  if (!customer_id) return null;
  const rows = rowsOf(await base44.asServiceRole.entities.Job.filter(
    { organization_id, customer_id }, { limit: 50 },
  )).filter((job) => !job.is_archived);
  return rows.length === 1 ? rows[0] : null;
}

// Job fields to stamp on an INBOUND item: the thread's own primary job when one is set,
// else the customer's sole active job (written to the thread). Zero or several -> nothing.
export async function threadJobFields(base44, conversation) {
  if (!conversation) return { job_id: null, job_number: null, job_name: null };
  if (conversation.job_id) {
    return {
      job_id: conversation.job_id,
      job_number: conversation.job_number || null,
      job_name: conversation.job_name || null,
    };
  }
  const job = await soleActiveJob(base44, {
    organization_id: conversation.organization_id,
    customer_id: conversation.customer_id,
  });
  if (!job) return { job_id: null, job_number: null, job_name: null };
  const fields = jobFields(job);
  await base44.asServiceRole.entities.Conversation.update(conversation.id, fields);
  return fields;
}

// A number already on file (primary customer phone or any directory contact) belongs to that customer.
export async function customerForPhone(base44, { organization_id, phone }) {
  if (!phone) return null;
  const row = rowsOf(await base44.asServiceRole.entities.ContactPhoneIndex.filter(
    { organization_id, phone_e164: phone }, { limit: 1 },
  ))[0];
  if (!row?.customer_id) return null;
  return { id: row.customer_id, name: row.customer_name || null };
}

// The customer whose email matches, when one is on file.
export async function customerForEmail(base44, { organization_id, email }) {
  const normalized = normalizeEmail(email);
  if (!normalized) return null;
  const row = rowsOf(await base44.asServiceRole.entities.Customer.filter(
    { organization_id, email: normalized }, { limit: 1 },
  ))[0];
  return row ? { id: row.id, name: row.name || null } : null;
}

// Resolve the canonical Conversation for this contact, creating it only when none exists.
export async function resolveConversation(base44, {
  organization_id,
  customer_id = null,
  phone = null,
  email = null,
  phone_number_id = null,
  contact_name = null,
}) {
  const identity = identityOf({ phone, email });
  const phoneE164 = typeof phone === "string" && phone.trim() ? phone.trim() : null;

  // Unknown customer: resolve it from the number/address on file so traffic always threads
  // under the customer instead of creating an orphan thread beside it.
  if (!customer_id && identity) {
    const match = phoneE164
      ? await customerForPhone(base44, { organization_id, phone: phoneE164 })
      : await customerForEmail(base44, { organization_id, email });
    if (match) {
      customer_id = match.id;
      contact_name = contact_name || match.name;
    }
  }

  if (customer_id) {
    const page = await base44.asServiceRole.entities.Conversation.filter(
      { organization_id, customer_id },
      { sort: "-last_activity_at", limit: 5 },
    );
    const existing = rowsOf(page)
      .slice()
      .sort((a, b) => newestFirst(a.last_activity_at || a.last_message_at, b.last_activity_at || b.last_message_at))[0];
    if (existing) {
      const patch = {};
      if (!existing.contact_identity && identity) patch.contact_identity = identity;
      if (!existing.contact_phone_e164 && phoneE164) patch.contact_phone_e164 = phoneE164;
      if (!existing.contact_name && contact_name) patch.contact_name = contact_name;
      if (!existing.phone_number_id && phone_number_id) patch.phone_number_id = phone_number_id;
      if (Object.keys(patch).length) {
        await base44.asServiceRole.entities.Conversation.update(existing.id, patch);
      }
      return { ...existing, ...patch };
    }
  }

  if (identity) {
    // An unlinked thread keyed by identity (or by the legacy phone field) is reused, never duplicated.
    const byIdentity = rowsOf(await base44.asServiceRole.entities.Conversation.filter(
      { organization_id, contact_identity: identity }, { limit: 1 },
    ))[0];
    if (byIdentity) return byIdentity;

    if (phoneE164) {
      const byPhone = rowsOf(await base44.asServiceRole.entities.Conversation.filter(
        { organization_id, contact_phone_e164: phoneE164, customer_id: null }, { limit: 1 },
      ))[0];
      if (byPhone) {
        await base44.asServiceRole.entities.Conversation.update(byPhone.id, { contact_identity: identity });
        return { ...byPhone, contact_identity: identity };
      }
    }
  } else {
    // No customer and no number/address (a legacy template send): one shared unkeyed thread per
    // org, reused, so repeated writes never pile up empty threads.
    const unkeyed = rowsOf(await base44.asServiceRole.entities.Conversation.filter(
      { organization_id, customer_id: null, contact_identity: null }, { limit: 1 },
    ))[0];
    if (unkeyed) return unkeyed;
  }

  return await base44.asServiceRole.entities.Conversation.create({
    organization_id,
    customer_id: customer_id || null,
    contact_identity: identity,
    contact_phone_e164: phoneE164,
    contact_name: contact_name || null,
    phone_number_id: phone_number_id || null,
    status: "open",
    unread_count: 0,
    has_sms: false,
    has_email: false,
    has_calls: false,
    is_starred: false,
  });
}

// Record one activity on the thread and return the Conversation id to stamp on the item.
//   channel: "SMS" | "Email" | "Call"   direction: "inbound" | "outbound"
// Inbound increments unread_count; an outbound reply clears it (the customer is answered).
export async function recordActivity(base44, {
  organization_id,
  customer_id = null,
  phone = null,
  email = null,
  phone_number_id = null,
  contact_name = null,
  job_id = null,
  job_number = null,
  job_name = null,
  channel,
  direction,
  at = null,
  preview = "",
  incrementUnread = false,
}) {
  const conversation = await resolveConversation(base44, {
    organization_id, customer_id, phone, email, phone_number_id, contact_name,
  });

  const when = at || new Date().toISOString();
  const previousAt = conversation.last_activity_at || conversation.last_message_at || null;
  const isNewest = !previousAt || new Date(when).getTime() >= new Date(previousAt).getTime();
  const snippet = String(preview || "").slice(0, PREVIEW_CHARS);
  const unread = Number(conversation.unread_count) || 0;

  const patch = {
    has_sms: !!conversation.has_sms || channel === "SMS",
    has_email: !!conversation.has_email || channel === "Email",
    has_calls: !!conversation.has_calls || channel === "Call",
    unread_count: incrementUnread ? unread + 1 : (direction === "outbound" ? 0 : unread),
  };

  // A send that came from a job stamps the thread's primary job, so the thread keeps its job
  // context even when the customer has several jobs.
  if (job_id) {
    patch.job_id = job_id;
    if (job_number) patch.job_number = job_number;
    if (job_name) patch.job_name = job_name;
  }

  if (isNewest) {
    patch.last_activity_at = when;
    patch.last_activity_channel = channel;
    patch.last_activity_preview = snippet;
    patch.last_activity_direction = direction;
    // Deprecated mirrors — kept so anything still reading the old fields agrees.
    patch.last_message_at = when;
    patch.last_message_preview = snippet;
    if (job_number) patch.job_number = job_number;
    if (job_name) patch.job_name = job_name;
  }

  await base44.asServiceRole.entities.Conversation.update(conversation.id, patch);
  return { ...conversation, ...patch };
}

// Refresh a call thread after its CallLog changed status (missed / voicemail / answered).
export async function refreshFromCall(base44, log) {
  if (!log?.conversation_id) return;
  const conversation = await base44.asServiceRole.entities.Conversation.get(log.conversation_id)
    .catch((e) => (e.status === 404 ? null : Promise.reject(e)));
  if (!conversation) return;

  const when = callTime(log);
  const previousAt = conversation.last_activity_at || conversation.last_message_at || null;
  const isNewest = !previousAt || new Date(when).getTime() >= new Date(previousAt).getTime();
  const patch = { has_calls: true };
  if (isNewest) {
    patch.last_activity_at = when;
    patch.last_activity_channel = "Call";
    patch.last_activity_preview = callPreview(log);
    patch.last_activity_direction = log.direction === "inbound" ? "inbound" : "outbound";
    patch.last_message_at = when;
    patch.last_message_preview = patch.last_activity_preview;
  }
  await base44.asServiceRole.entities.Conversation.update(conversation.id, patch);
}

// Merge `source` into `target`: re-point its items, combine counters, retire the source.
// Used when an unknown number/email is converted to a customer (no duplicate threads).
export async function mergeConversations(base44, { source, target }) {
  if (!source?.id || !target?.id || source.id === target.id) return target;

  const orgId = target.organization_id;
  for (const entity of ["CommMessage", "CallLog"]) {
    const rows = rowsOf(await base44.asServiceRole.entities[entity].filter(
      { organization_id: orgId, conversation_id: source.id }, { limit: PAGE },
    ));
    if (rows.length) {
      await base44.asServiceRole.entities[entity].bulkUpdate(
        rows.map((row) => ({ id: row.id, conversation_id: target.id })),
      );
    }
  }

  const sourceAt = source.last_activity_at || source.last_message_at || null;
  const targetAt = target.last_activity_at || target.last_message_at || null;
  const sourceIsNewer = !!sourceAt && (!targetAt || new Date(sourceAt).getTime() > new Date(targetAt).getTime());

  const patch = {
    unread_count: (Number(target.unread_count) || 0) + (Number(source.unread_count) || 0),
    has_sms: !!target.has_sms || !!source.has_sms,
    has_email: !!target.has_email || !!source.has_email,
    has_calls: !!target.has_calls || !!source.has_calls,
    is_starred: !!target.is_starred || !!source.is_starred,
  };
  if (sourceIsNewer) {
    patch.last_activity_at = sourceAt;
    patch.last_activity_channel = source.last_activity_channel || null;
    patch.last_activity_preview = source.last_activity_preview || source.last_message_preview || null;
    patch.last_activity_direction = source.last_activity_direction || null;
    patch.last_message_at = sourceAt;
    patch.last_message_preview = patch.last_activity_preview;
  }
  if (!target.contact_identity && source.contact_identity) patch.contact_identity = source.contact_identity;
  if (!target.contact_phone_e164 && source.contact_phone_e164) patch.contact_phone_e164 = source.contact_phone_e164;
  if (!target.contact_name && source.contact_name) patch.contact_name = source.contact_name;

  await base44.asServiceRole.entities.Conversation.update(target.id, patch);
  await base44.asServiceRole.entities.Conversation.delete(source.id);
  return { ...target, ...patch };
}