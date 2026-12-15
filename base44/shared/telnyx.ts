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

// Base64 for Telnyx client_state (UTF-8 safe, no Node Buffer in the Deno runtime).
export function b64Encode(str) {
  const bytes = new TextEncoder().encode(str);
  let bin = "";
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin);
}

// Inverse of b64Encode: base64 -> UTF-8 string (client_state round-trip).
export function b64Decode(b64) {
  const bin = atob(b64);
  const bytes = Uint8Array.from(bin, (c) => c.charCodeAt(0));
  return new TextDecoder().decode(bytes);
}

// Single Telnyx API call. Returns { ok, status, body } instead of throwing so callers
// can report provider errors to the UI. Key defaults to the TELNYX_API_KEY secret.
export async function telnyx(method, path, body, { apiKey, timeoutMs = 15000 } = {}) {
  const res = await fetch(`https://api.telnyx.com/v2${path}`, {
    method,
    headers: {
      "Authorization": `Bearer ${apiKey || Deno.env.get("TELNYX_API_KEY")}`,
      "Content-Type": "application/json",
    },
    body: body === undefined ? undefined : JSON.stringify(body),
    signal: AbortSignal.timeout(timeoutMs),
  });
  const parsed = await res.json().catch(() => ({}));
  return { ok: res.ok, status: res.status, body: parsed };
}

// A recording's download URL is a pre-signed link that expires after 10 minutes, so it can never be
// trusted from storage: resolve a fresh one whenever the audio is played or first attached.
export async function recordingDownloadUrl({ recordingId, sessionId } = {}) {
  let id = recordingId;
  if (!id && sessionId) {
    const list = await telnyx("GET", `/recordings?filter[call_session_id]=${encodeURIComponent(sessionId)}`);
    const rows = (list.body?.data || []).filter((r) => r.status === "completed");
    rows.sort((a, b) => String(b.recording_started_at || "").localeCompare(String(a.recording_started_at || "")));
    id = rows[0]?.id;
  }
  if (!id) return null;
  const detail = await telnyx("GET", `/recordings/${id}`);
  const data = detail.body?.data || {};
  return {
    url: data.download_urls?.mp3 || data.download_urls?.wav || null,
    durationSeconds: data.duration_millis ? Math.round(data.duration_millis / 1000) : 0,
  };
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