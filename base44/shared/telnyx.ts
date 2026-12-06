// Shared Telnyx/messaging helpers used by telnyxWebhook and sendSms.

// Normalize a US/Canada-default phone to E.164.
export function normalizeE164(input) {
  if (!input) return null;
  const s = String(input).trim();
  if (s.startsWith("+")) return s.replace(/[^\d+]/g, "");
  const digits = s.replace(/\D/g, "");
  if (digits.length === 10) return `+1${digits}`;
  if (digits.length === 11 && digits.startsWith("1")) return `+${digits}`;
  return digits ? `+${digits}` : null;
}

// SDK list/filter with options returns a page; helpers expect a plain array.
export function rowsOf(page) {
  if (Array.isArray(page)) return page;
  return page?.items || [];
}

export function json(obj, status) {
  return new Response(JSON.stringify(obj), { status, headers: { "Content-Type": "application/json" } });
}

// Find the thread for (org, sending number, contact phone) or create it.
// incrementUnread is true for inbound traffic only.
export async function findOrCreateConversation(base44, {
  organization_id,
  phone_number_id,
  contact_phone_e164,
  customer_id,
  preview,
  incrementUnread = false,
}) {
  const rows = rowsOf(await base44.asServiceRole.entities.Conversation.filter(
    { organization_id, phone_number_id, contact_phone_e164 }, { limit: 1 },
  ));
  const now = new Date().toISOString();
  if (rows.length) {
    const conv = rows[0];
    await base44.asServiceRole.entities.Conversation.update(conv.id, {
      last_message_at: now,
      last_message_preview: (preview || "").slice(0, 160),
      ...(incrementUnread ? { unread_count: (conv.unread_count || 0) + 1 } : {}),
      ...(customer_id && !conv.customer_id ? { customer_id } : {}),
    });
    return { ...conv, ...(customer_id && !conv.customer_id ? { customer_id } : {}) };
  }
  return await base44.asServiceRole.entities.Conversation.create({
    organization_id, phone_number_id, contact_phone_e164, customer_id,
    last_message_at: now,
    last_message_preview: (preview || "").slice(0, 160),
    unread_count: incrementUnread ? 1 : 0, status: "open",
  });
}