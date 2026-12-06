// telnyxWebhook — single Telnyx webhook endpoint for all shops (multi-tenant).
// Reconciled to the real Base44 schema:
//   - Phone entity is TwilioPhoneNumber; its E.164 field is `phone_number`.
//   - CommMessage phone fields are `to_phone` / `from_phone`; MMS media reuses `attachments[]`;
//     inbound status is "received".
//   - Notification fields: assignee_id, is_read, type (enum incl. "sms_inbound"), target_roles.
//   - Contact matching via ContactPhoneIndex (primary + each contact's phone).
//
// PUBLIC / unauthenticated backend function — Telnyx calls it server-to-server and it
// authenticates via the Ed25519 signature, not a user session.
// Required Base44 secrets: TELNYX_API_KEY, TELNYX_PUBLIC_KEY.
//
// Flow: read RAW body -> verify signature + timestamp -> parse -> resolve shop by the number
// we own -> dispatch by event_type -> scope every DB op to organization_id.
// RLS note: a webhook has no logged-in user, so all DB access uses asServiceRole (bypasses
// RLS). That's correct here — the request is authenticated by the signature, and tenant
// isolation is enforced by resolving organization_id from the number and scoping to it.

import { createClientFromRequest } from 'npm:@base44/sdk@0.8.54';

const TELNYX_API = "https://api.telnyx.com/v2";

const STOP_WORDS = ["STOP", "STOPALL", "UNSUBSCRIBE", "CANCEL", "END", "QUIT"];
const START_WORDS = ["START", "UNSTOP", "YES"];
const HELP_WORDS = ["HELP", "INFO"];

// Service-role client, created per request inside the handler.
let base44;

export default async function (req) {
  base44 = createClientFromRequest(req);

  // 1. Raw body first (signature is computed over the exact bytes Telnyx sent).
  const raw = await req.text();

  // 2. Verify signature.
  const sig = req.headers.get("telnyx-signature-ed25519");
  const ts = req.headers.get("telnyx-timestamp");
  if (!(await verifyTelnyxSignature(raw, sig, ts))) {
    return json({ error: "invalid signature" }, 401);
  }

  // 3. Parse + resolve tenant.
  let body;
  try {
    body = JSON.parse(raw);
  } catch {
    return json({ error: "bad json" }, 400);
  }

  const data = body?.data || {};
  const eventType = data.event_type || "";
  const payload = data.payload || {};
  const eventId = data.id;

  try {
    const resolved = await resolveShop(eventType, payload);
    if (!resolved) {
      // Not a number we own -> ack 200 so Telnyx stops retrying.
      return json({ status: "ignored", reason: "no matching number" }, 200);
    }
    const { organization_id, phoneNumber } = resolved;

    switch (true) {
      case eventType === "message.received":
        await handleInboundMessage({ organization_id, phoneNumber, payload });
        break;

      case eventType === "message.sent":
      case eventType === "message.finalized":
        await handleMessageStatus({ organization_id, payload });
        break;

      case eventType === "call.initiated":
        await handleInboundCall({ organization_id, phoneNumber, payload });
        break;

      case eventType.startsWith("brand."):
      case eventType.startsWith("campaign."):
      case eventType.startsWith("tfn_verification."):
      case eventType.startsWith("number_order."):
        await handleComplianceStatus({ organization_id, eventType, payload });
        break;

      default:
        return json({ status: "ignored", event_type: eventType }, 200);
    }

    return json({ status: "ok" }, 200);
  } catch (err) {
    // Log and still 200 to avoid retry storms on a bug in our own code. If you WANT Telnyx
    // to retry a transient failure, throw/return 500 from the specific handler instead.
    console.error("telnyxWebhook error", { eventType, eventId, msg: String(err) });
    return json({ status: "error", handled: false }, 200);
  }
}

// ---------------------------------------------------------------------------
// Tenant resolution
// ---------------------------------------------------------------------------
async function resolveShop(eventType, payload) {
  // Compliance events carry no phone number -> resolve via CommsProfile by Telnyx id.
  if (
    eventType.startsWith("brand.") ||
    eventType.startsWith("campaign.") ||
    eventType.startsWith("tfn_verification.") ||
    eventType.startsWith("number_order.")
  ) {
    const profile = await findCommsProfileForComplianceEvent(payload);
    return profile ? { organization_id: profile.organization_id, phoneNumber: null } : null;
  }

  // Messaging/voice events carry phone numbers -> find the one that's ours.
  for (const num of extractOurNumberCandidates(eventType, payload)) {
    const e164 = normalizeE164(num);
    if (!e164) continue;
    const rows = rowsOf(await base44.asServiceRole.entities.TwilioPhoneNumber.filter(
      { phone_number: e164 }, { limit: 1 },
    ));
    if (rows.length) {
      return { organization_id: rows[0].organization_id, phoneNumber: rows[0] };
    }
  }
  return null;
}

function extractOurNumberCandidates(eventType, payload) {
  const list = [];
  const direction = payload.direction; // "inbound" | "outbound" | "incoming"
  if (eventType.startsWith("message.")) {
    const toNums = (payload.to || []).map((t) => t.phone_number);
    const fromNum = payload.from?.phone_number || payload.from;
    if (direction === "outbound") list.push(fromNum, ...toNums);
    else list.push(...toNums, fromNum);
  } else if (eventType.startsWith("call.")) {
    if (direction === "incoming" || direction === "inbound") list.push(payload.to, payload.from);
    else list.push(payload.from, payload.to);
  }
  return list.filter(Boolean);
}

async function findCommsProfileForComplianceEvent(payload) {
  const tries = [
    ["campaign_id", payload.campaignId || payload.campaign_id],
    ["brand_id", payload.brandId || payload.brand_id],
    ["tollfree_verification_id", payload.id || payload.verification_id],
    ["messaging_profile_id", payload.messaging_profile_id],
  ];
  for (const [field, value] of tries) {
    if (!value) continue;
    const rows = rowsOf(await base44.asServiceRole.entities.CommsProfile.filter(
      { [field]: value }, { limit: 1 },
    ));
    if (rows.length) return rows[0];
  }
  return null;
}

// ---------------------------------------------------------------------------
// Handler: inbound message
// ---------------------------------------------------------------------------
async function handleInboundMessage({ organization_id, phoneNumber, payload }) {
  const fromE164 = normalizeE164(payload.from?.phone_number || payload.from);
  const providerMessageId = payload.id;
  const text = (payload.text || "").trim();

  // Idempotency: Telnyx redelivers. Skip if we already stored this provider id.
  const dupe = rowsOf(await base44.asServiceRole.entities.CommMessage.filter(
    { provider_message_id: providerMessageId }, { limit: 1 },
  ));
  if (dupe.length) return;

  // Consent keywords (STOP / START / HELP) — enforced in the backend, not the UI.
  const keyword = detectKeyword(text);
  if (keyword === "STOP") {
    await upsertConsent({
      organization_id, phone_e164: fromE164, status: "opted_out",
      source: "sms_keyword", opt_out_keyword: firstWord(text),
    });
  } else if (keyword === "START") {
    await upsertConsent({
      organization_id, phone_e164: fromE164, status: "opted_in",
      source: "sms_keyword", consent_text: text,
    });
  } else if (keyword === "HELP") {
    await sendComplianceReply({ phoneNumber, toE164: fromE164, text: await helpText(organization_id) });
  }

  // Match the primary customer phone OR a contact's phone (super/PM) via ContactPhoneIndex.
  const match = await matchPhoneOwner(organization_id, fromE164);
  const conversation = await findOrCreateConversation({
    organization_id,
    phone_number_id: phoneNumber.id,
    contact_phone_e164: fromE164,
    customer_id: match?.customer_id || null,
    preview: text,
  });

  await base44.asServiceRole.entities.CommMessage.create({
    organization_id,
    conversation_id: conversation.id,
    customer_id: match?.customer_id || null,
    customer_name: match?.customer_name || null,
    from_name: match?.contact_name || match?.customer_name || null, // who actually texted
    channel: payload.media?.length ? "MMS" : "SMS",
    direction: "inbound",
    status: "received",
    provider: "telnyx",
    provider_message_id: providerMessageId,
    from_phone: fromE164,
    to_phone: phoneNumber.phone_number,
    body: text,
    attachments: (payload.media || []).map((m) => ({
      url: m.url, name: (m.url || "").split("/").pop(), type: m.content_type,
    })),
    segments: payload.parts || 1,
    sent_at: payload.received_at || new Date().toISOString(),
  });

  // Notify the assigned employee.
  const employeeId = conversation.assigned_employee_id || phoneNumber.assigned_employee_id;
  if (employeeId && keyword !== "STOP") {
    const who = match?.contact_name
      ? `${match.contact_name}${match.customer_name ? ` (${match.customer_name})` : ""}`
      : match?.customer_name;
    await base44.asServiceRole.entities.Notification.create({
      organization_id,
      // VERIFY: assignee_id targets a User. If assigned_employee_id is an Employee id,
      // map it to the user id before here.
      assignee_id: employeeId,
      type: "sms_inbound", // distinct type powers the bell's Texts icon/filter
      title: `New text${who ? ` from ${who}` : ""}`,
      body: text.slice(0, 140),
      link: `/inbox/${conversation.id}`,
      is_read: false,
      target_roles: [],
    });
  }
}

// ---------------------------------------------------------------------------
// Handler: outbound message status (delivery receipt)
// ---------------------------------------------------------------------------
async function handleMessageStatus({ organization_id, payload }) {
  const providerMessageId = payload.id;
  const rows = rowsOf(await base44.asServiceRole.entities.CommMessage.filter(
    { organization_id, provider_message_id: providerMessageId }, { limit: 1 },
  ));
  if (!rows.length) return;

  const msg = rows[0];
  const recipient = (payload.to || [])[0] || {};
  const status = recipient.status || payload.status; // sent | delivered | failed ...
  const errors = payload.errors || [];

  await base44.asServiceRole.entities.CommMessage.update(msg.id, {
    status,
    error_code: errors.length ? String(errors[0].code) : null,
    error_message: errors.length ? (errors[0].detail || errors[0].title) : msg.error_message,
    sent_at: status === "sent" && !msg.sent_at ? new Date().toISOString() : msg.sent_at,
    segments: payload.parts || msg.segments,
    cost: payload.cost?.amount ? Number(payload.cost.amount) : msg.cost,
  });
}

// ---------------------------------------------------------------------------
// Handler: inbound call  (Phase 2 — structure in place, ring is a TODO)
// ---------------------------------------------------------------------------
async function handleInboundCall({ organization_id, phoneNumber, payload }) {
  const fromE164 = normalizeE164(payload.from);
  const match = await matchPhoneOwner(organization_id, fromE164);
  const conversation = await findOrCreateConversation({
    organization_id,
    phone_number_id: phoneNumber.id,
    contact_phone_e164: fromE164,
    customer_id: match?.customer_id || null,
    preview: "Incoming call",
  });

  // Write the CallLog in "ringing" so the UI shows a live call. Later call.* events
  // (answered/hangup/recording.saved) update this row — match by call_control_id.
  await base44.asServiceRole.entities.CallLog.create({
    organization_id,
    conversation_id: conversation.id,
    customer_id: match?.customer_id || null,
    phone_number_id: phoneNumber.id,
    direction: "inbound",
    from_e164: fromE164,
    to_e164: phoneNumber.phone_number,
    call_control_id: payload.call_control_id,
    call_session_id: payload.call_session_id,
    status: "ringing",
    started_at: payload.start_time || new Date().toISOString(),
  });

  // PHASE 2 ring logic via startCall(): transfer to assigned employees per
  // TwilioPhoneNumber.ring_strategy; on no-answer take voicemail + send the missed-call
  // text via sendSms() using CommsProfile.missed_call_message; update this CallLog on later
  // events. Stubbed so routing is correct now.
}

// ---------------------------------------------------------------------------
// Handler: 10DLC / toll-free / number-order status
// ---------------------------------------------------------------------------
async function handleComplianceStatus({ organization_id, eventType, payload }) {
  const rows = rowsOf(await base44.asServiceRole.entities.CommsProfile.filter(
    { organization_id }, { limit: 1 },
  ));
  if (!rows.length) return;
  const profile = rows[0];

  const patch = {};
  if (eventType.startsWith("brand.")) {
    patch.brand_status = payload.status || payload.identityStatus;
    if (payload.vettingScore != null) patch.vetting_score = payload.vettingScore;
  } else if (eventType.startsWith("campaign.")) {
    patch.campaign_status = payload.status || payload.campaignStatus;
    if (payload.rejectionReason) patch.rejection_reason = payload.rejectionReason;
  } else if (eventType.startsWith("tfn_verification.")) {
    patch.tollfree_status = payload.status;
  }

  const liveNow =
    patch.campaign_status === "active" ||
    patch.brand_status === "active" ||
    patch.tollfree_status === "verified";
  if (liveNow && profile.comms_status === "pending_review") patch.comms_status = "active";

  await base44.asServiceRole.entities.CommsProfile.update(profile.id, patch);

  await base44.asServiceRole.entities.Notification.create({
    organization_id,
    type: "info",
    title: "Texting registration update",
    body: `${eventType}: ${patch.campaign_status || patch.brand_status || patch.tollfree_status || "updated"}`,
    is_read: false,
    target_roles: ["owner", "admin"], // shop owner/admin, no single assignee
  });
}

// ---------------------------------------------------------------------------
// Match: who a phone belongs to (primary customer phone OR any contact's phone)
// ---------------------------------------------------------------------------
async function matchPhoneOwner(organization_id, e164) {
  if (!e164) return null;
  const rows = rowsOf(await base44.asServiceRole.entities.ContactPhoneIndex.filter(
    { organization_id, phone_e164: e164 }, { limit: 5 },
  ));
  if (!rows.length) return null;

  // Same phone on multiple customers (e.g. a GC super who's a contact on several jobs) is
  // genuinely ambiguous — don't guess. Leave it unlinked for staff to attach.
  const uniqueCustomers = new Set(rows.map((r) => r.customer_id));
  if (uniqueCustomers.size > 1) return null;

  const r = rows[0];
  return {
    customer_id: r.customer_id,
    customer_name: r.customer_name || null,
    contact_id: r.contact_id || null,
    contact_name: r.contact_name || null,
  };
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------
async function verifyTelnyxSignature(raw, sigB64, timestamp) {
  try {
    if (!sigB64 || !timestamp) return false;
    const ageSec = Math.abs(Date.now() / 1000 - Number(timestamp));
    if (!Number.isFinite(ageSec) || ageSec > 300) return false; // replay guard, 5 min

    const pubB64 = Deno.env.get("TELNYX_PUBLIC_KEY");
    if (!pubB64) { console.error("TELNYX_PUBLIC_KEY not set"); return false; }

    const key = await crypto.subtle.importKey(
      "raw", b64ToBytes(pubB64), { name: "Ed25519" }, false, ["verify"],
    );
    const signed = new TextEncoder().encode(`${timestamp}|${raw}`);
    return await crypto.subtle.verify("Ed25519", key, b64ToBytes(sigB64), signed);
  } catch (e) {
    console.error("signature verify threw", String(e));
    return false;
  }
}

function detectKeyword(text) {
  const w = firstWord(text).toUpperCase();
  if (STOP_WORDS.includes(w)) return "STOP";
  if (START_WORDS.includes(w)) return "START";
  if (HELP_WORDS.includes(w)) return "HELP";
  return null;
}

function firstWord(text) {
  return (text || "").trim().split(/\s+/)[0] || "";
}

async function upsertConsent({ organization_id, phone_e164, status, source, consent_text, opt_out_keyword }) {
  const rows = rowsOf(await base44.asServiceRole.entities.ContactConsent.filter(
    { organization_id, phone_e164 }, { limit: 1 },
  ));
  const now = new Date().toISOString();
  if (rows.length) {
    await base44.asServiceRole.entities.ContactConsent.update(rows[0].id, {
      status,
      ...(status === "opted_out" ? { opted_out_at: now, opt_out_keyword } : {}),
      ...(consent_text ? { consent_text } : {}),
    });
  } else {
    await base44.asServiceRole.entities.ContactConsent.create({
      organization_id, phone_e164, status, source,
      consent_text: consent_text || null,
      captured_at: now, captured_by: "sms_keyword",
      ...(status === "opted_out" ? { opted_out_at: now, opt_out_keyword } : {}),
    });
  }
}

async function findOrCreateConversation({ organization_id, phone_number_id, contact_phone_e164, customer_id, preview }) {
  const rows = rowsOf(await base44.asServiceRole.entities.Conversation.filter(
    { organization_id, phone_number_id, contact_phone_e164 }, { limit: 1 },
  ));
  const now = new Date().toISOString();
  if (rows.length) {
    const conv = rows[0];
    await base44.asServiceRole.entities.Conversation.update(conv.id, {
      last_message_at: now,
      last_message_preview: (preview || "").slice(0, 160),
      unread_count: (conv.unread_count || 0) + 1,
      ...(customer_id && !conv.customer_id ? { customer_id } : {}),
    });
    return { ...conv, ...(customer_id && !conv.customer_id ? { customer_id } : {}) };
  }
  return await base44.asServiceRole.entities.Conversation.create({
    organization_id, phone_number_id, contact_phone_e164, customer_id,
    last_message_at: now,
    last_message_preview: (preview || "").slice(0, 160),
    unread_count: 1, status: "open",
  });
}

// HELP/compliance replies bypass the opt-out gate on purpose -> go direct to provider.
async function sendComplianceReply({ phoneNumber, toE164, text }) {
  const profiles = rowsOf(await base44.asServiceRole.entities.CommsProfile.filter(
    { organization_id: phoneNumber.organization_id }, { limit: 1 },
  ));
  const profile = profiles[0];
  if (!profile?.messaging_profile_id) return;

  await fetch(`${TELNYX_API}/messages`, {
    method: "POST",
    headers: {
      "Authorization": `Bearer ${Deno.env.get("TELNYX_API_KEY")}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      from: phoneNumber.phone_number,
      to: toE164,
      text,
      messaging_profile_id: profile.messaging_profile_id,
    }),
  });
}

async function helpText(organization_id) {
  const orgs = rowsOf(await base44.asServiceRole.entities.Organization.filter(
    { id: organization_id }, { limit: 1 },
  ));
  const name = orgs[0]?.name || "our shop";
  return `${name}: Msg&data rates may apply. Reply STOP to unsubscribe. Contact us for help.`;
}

function normalizeE164(input) {
  if (!input) return null;
  const s = String(input).trim();
  if (s.startsWith("+")) return s.replace(/[^\d+]/g, "");
  const digits = s.replace(/\D/g, "");
  if (digits.length === 10) return `+1${digits}`;
  if (digits.length === 11 && digits.startsWith("1")) return `+${digits}`;
  return digits ? `+${digits}` : null;
}

function b64ToBytes(b64) {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

// SDK list/filter with options returns a page; helpers below expect a plain array.
function rowsOf(page) {
  if (Array.isArray(page)) return page;
  return page?.items || [];
}

function json(obj, status) {
  return new Response(JSON.stringify(obj), { status, headers: { "Content-Type": "application/json" } });
}