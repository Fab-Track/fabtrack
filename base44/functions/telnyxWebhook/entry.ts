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
import { normalizeE164, rowsOf, json, b64Encode, b64Decode, telnyx, recordingDownloadUrl } from '../../shared/telnyx.ts';
import { recordActivity, refreshFromCall, threadJobFields } from '../../shared/conversations.ts';
import { ensureValidToken, buildRawEmail, sendGmailMessage } from '../../shared/gmail.js';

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
      // A saved recording is matched to its CallLog by session id, not by the number, so it must
      // still be handled when the number lookup comes up empty — otherwise the URL is never written.
      if (eventType === "call.recording.saved") {
        await handleRecordingSaved({ payload });
        return json({ status: "ok", matched_by: "session" }, 200);
      }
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

      case eventType === "call.answered":
        await handleCallAnswered({ payload });
        break;

      case eventType === "call.bridged":
        await handleCallBridged({ payload });
        break;

      case eventType === "call.gather.ended":
        await handleGatherEnded({ payload });
        break;

      case eventType === "call.hangup":
        await handleCallHangup({ payload });
        break;

      case eventType === "call.recording.saved":
        await handleRecordingSaved({ payload });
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
  // Canonical thread maintenance: one thread per contact, unread bumped for the inbound.
  const conversation = await recordActivity(base44, {
    organization_id,
    customer_id: match?.customer_id || null,
    phone: fromE164,
    phone_number_id: phoneNumber.id,
    contact_name: match?.contact_name || match?.customer_name || null,
    channel: "SMS",
    direction: "inbound",
    at: payload.received_at || new Date().toISOString(),
    preview: text || (payload.media?.length ? "[MMS]" : ""),
    incrementUnread: true,
  });

  // Inbound is never guessed onto a job: the thread's own job, else the customer's sole active
  // job. Zero or several jobs -> the message stays unlinked.
  const job = await threadJobFields(base44, conversation);

  await base44.asServiceRole.entities.CommMessage.create({
    organization_id,
    conversation_id: conversation.id,
    customer_id: match?.customer_id || null,
    customer_name: match?.customer_name || null,
    job_id: job.job_id,
    job_number: job.job_number,
    job_name: job.job_name,
    from_name: match?.contact_name || match?.customer_name || null, // who actually texted
    channel: payload.media?.length ? "MMS" : "SMS",
    direction: "inbound",
    status: "received",
    provider: "telnyx",
    provider_message_id: providerMessageId,
    from_phone: fromE164,
    to_phone: phoneNumber.phone_number,
    body: text,
    attachments: await saveInboundMedia(payload.media),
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

// MMS media sits behind Telnyx's authenticated API and its links expire, so copy each item into
// app storage and keep the private file URI on the message (the UI signs it for display).
// A media item that fails to download never loses the message itself.
async function saveInboundMedia(media) {
  const items = Array.isArray(media) ? media.slice(0, 10) : [];
  const saved = [];

  for (const m of items) {
    const url = m?.url;
    if (!url) continue;
    const type = m.content_type || "";
    const name = decodeURIComponent((url.split("?")[0].split("/").pop() || "attachment")).slice(-80);
    try {
      const res = await fetch(url, {
        headers: { Authorization: `Bearer ${Deno.env.get("TELNYX_API_KEY")}` },
        signal: AbortSignal.timeout(20000),
      });
      if (!res.ok) continue;
      const bytes = await res.arrayBuffer();
      const file = new File([bytes], name, { type: type || "application/octet-stream" });
      const uploaded = await base44.asServiceRole.integrations.Core.UploadPrivateFile({ file });
      if (uploaded?.file_uri) saved.push({ url: uploaded.file_uri, name, type });
    } catch {
      // skip this item
    }
  }

  return saved;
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
  // Outbound legs (click-to-call, forwards) also fire call.initiated — only incoming calls
  // ring the shop and get an inbound CallLog.
  if (payload.direction !== "incoming" && payload.direction !== "inbound") return;

  const fromE164 = normalizeE164(payload.from);
  const match = await matchPhoneOwner(organization_id, fromE164);
  const conversation = await recordActivity(base44, {
    organization_id,
    customer_id: match?.customer_id || null,
    phone: fromE164,
    phone_number_id: phoneNumber.id,
    contact_name: match?.contact_name || match?.customer_name || null,
    channel: "Call",
    direction: "inbound",
    at: payload.start_time || new Date().toISOString(),
    preview: "Incoming call",
    incrementUnread: true,
  });

  // Write the CallLog in "ringing" so the UI shows a live call. Later call.* events
  // (answered/hangup/recording.saved) update this row — match by call_control_id.
  const job = await threadJobFields(base44, conversation);

  const callLog = await base44.asServiceRole.entities.CallLog.create({
    organization_id,
    conversation_id: conversation.id,
    customer_id: match?.customer_id || null,
    job_id: job.job_id,
    job_number: job.job_number,
    job_name: job.job_name,
    phone_number_id: phoneNumber.id,
    direction: "inbound",
    from_e164: fromE164,
    to_e164: phoneNumber.phone_number,
    call_control_id: payload.call_control_id,
    call_session_id: payload.call_session_id,
    status: "ringing",
    started_at: payload.start_time || new Date().toISOString(),
  });

  const targets = (phoneNumber.forward_to_numbers || []).map(normalizeE164).filter(Boolean);
  if (targets.length === 0) return;   // nothing to forward to

  // Forward via Telnyx transfer: answers the inbound leg, dials the shop number with the
  // business number as caller ID, plays ringback, and bridges on answer. One command, no race.
  // (True simultaneous ring across multiple numbers is a later enhancement — forward to the first.)
  //
  // timeout_secs stops ringing the cell BEFORE its carrier voicemail picks up, so FabTrack can
  // take the caller to its own voicemail instead of bridging them into the carrier's. When the
  // transfer is not answered, Telnyx cancels the destination leg (CANCEL/487) and leaves the
  // original call active in ringback for further commands — that hangup is our voicemail trigger
  // (see handleForwardNoAnswer). Both client_state fields carry the same payload so the trigger
  // matches whichever leg Telnyx reports the cancellation on.
  const profile = await loadCommsProfile(organization_id);
  const ringSecs = Number(profile?.voicemail_ring_seconds) || 15;
  const forwardState = b64Encode(JSON.stringify({
    purpose: "inbound_transfer",
    inbound_leg: payload.call_control_id,
    organization_id,
    call_log_id: callLog.id,
  }));
  // Mark the forward BEFORE issuing it: Telnyx bridges the caller to ringback immediately, and
  // this flag is what tells a ringback bridge apart from a real pickup (see handleCallBridged).
  await base44.asServiceRole.entities.CallLog.update(callLog.id, { forwarded_to_e164: targets[0] });

  await telnyx("POST", `/calls/${payload.call_control_id}/actions/transfer`, {
    to: targets[0],
    from: phoneNumber.phone_number,
    timeout_secs: ringSecs,
    client_state: forwardState,
    target_leg_client_state: forwardState,
  });
}

// ---------------------------------------------------------------------------
// Handler: call answered — outbound click-to-call bridge
// Leg A rings the employee; they press 1, then Leg B rings the customer; both are
// bridged together. Inbound forwards no longer come through here — they use Telnyx transfer.
// ---------------------------------------------------------------------------
async function handleCallAnswered({ payload }) {
  const state = decodeClientState(payload.client_state);

  if (state?.purpose === "inbound_voicemail") {           // inbound leg answered for voicemail
    const log = await findCallLogByControlId(payload.call_control_id)
      || (state.call_log_id ? await base44.asServiceRole.entities.CallLog.get(state.call_log_id).catch(() => null) : null);
    if (!log || log.ended_at || log.answered_at) return;  // caller gone / real pickup -> nothing
    await startGreetingAndRecording(log);
    return;
  }
  if (state?.purpose === "click_to_call_legA") {          // employee answered -> confirm human
    await telnyx("POST", `/calls/${payload.call_control_id}/actions/gather_using_speak`, {
      payload: `Call with ${state.customer_name || "your customer"}. Press 1 to connect, or hang up to cancel.`,
      voice: "female", language: "en-US",
      valid_digits: "1", minimum_digits: 1, maximum_digits: 1, timeout_millis: 10000,
      client_state: payload.client_state,
    });
    return;
  }
  if (state?.purpose === "click_to_call_legB") {          // customer answered -> record? -> bridge
    if (state.record && state.recording_announcement_text) {
      await telnyx("POST", `/calls/${payload.call_control_id}/actions/speak`,
        { payload: state.recording_announcement_text, voice: "female", language: "en-US" });
      await telnyx("POST", `/calls/${payload.call_control_id}/actions/record_start`,
        { format: "mp3", channels: "dual" });
    }
    const bridgeResp = await telnyx("POST", `/calls/${state.legA_call_control_id}/actions/bridge`,
      { call_control_id: payload.call_control_id });
    if (!bridgeResp.ok) {                     // employee leg gone -> don't connect to silence
      await telnyx("POST", `/calls/${payload.call_control_id}/actions/hangup`, {});
      return;
    }
    await updateCallLogByControlId(state.legA_call_control_id,
      { status: "answered", answered_at: new Date().toISOString() });
    return;
  }

  // Inbound forward: the transfer's destination leg answered, so a human picked up the cell.
  await markForwardAnswered({ payload, state });
}

// The transfer's destination leg answered: a human picked up the shop cell. That leg has no
// CallLog of its own, so it is matched to the inbound call by its tagged state or session id.
// This is the ONLY thing that marks a forwarded call answered — a ringback bridge must not.
async function markForwardAnswered({ payload, state }) {
  const ccid = payload.call_control_id;
  if (await findCallLogByControlId(ccid)) return;          // one of our own legs
  let inLog = (state?.inbound_leg && state.inbound_leg !== ccid)
    ? await findCallLogByControlId(state.inbound_leg)
    : null;
  if (!inLog) inLog = await findInboundLogBySession(payload.call_session_id);
  if (!inLog || inLog.answered_at || inLog.ended_at) return;
  await base44.asServiceRole.entities.CallLog.update(inLog.id, {
    status: "answered", answered_at: new Date().toISOString(),
  });
}

// A bridge completed. For a forwarded inbound call Telnyx bridges the caller to ringback the
// moment the transfer is issued (measured: ~3s in, before the cell ever rings), so a bridge is
// NOT proof a human picked up — that is marked when the destination leg answers
// (markForwardAnswered). Every other bridge keeps its answered signal.
async function handleCallBridged({ payload }) {
  const log = await findCallLogByControlId(payload.call_control_id);
  if (!log || log.answered_at) return;
  if (log.forwarded_to_e164) return;
  await base44.asServiceRole.entities.CallLog.update(log.id, {
    status: "answered", answered_at: new Date().toISOString(),
  });
}

// Employee pressed a digit (or the gather timed out) on Leg A.
async function handleGatherEnded({ payload }) {
  const state = decodeClientState(payload.client_state);
  if (!state || state.purpose !== "click_to_call_legA") return;
  if (payload.digits !== "1") {                            // no confirm -> cancel
    await telnyx("POST", `/calls/${payload.call_control_id}/actions/hangup`, {});
    await updateCallLogByControlId(payload.call_control_id, { status: "missed" });
    return;
  }
  const legBState = b64Encode(JSON.stringify({ ...state, purpose: "click_to_call_legB",
    legA_call_control_id: payload.call_control_id }));
  const resp = await telnyx("POST", "/calls", {
    connection_id: payload.connection_id,
    to: state.to_customer_e164, from: state.business_number, client_state: legBState });
  const legB = resp.body?.data;
  if (legB?.call_control_id) {
    await updateCallLogByControlId(payload.call_control_id, { peer_call_control_id: legB.call_control_id });
  }
}

// ---------------------------------------------------------------------------
// Handler: call hangup — close the log, run the missed-call text-back
// ---------------------------------------------------------------------------
async function handleCallHangup({ payload }) {
  const state = decodeClientState(payload.client_state);
  const ccid = payload.call_control_id;

  // Orphaned-leg teardown: if one click-to-call leg drops before the two bridge, tear down the
  // peer so it doesn't keep ringing or connect to silence. Only before answered_at — once
  // bridged, Telnyx handles both legs.
  if (state?.purpose === "click_to_call_legA") {
    const log = await findCallLogByControlId(ccid);
    if (log && !log.answered_at && log.peer_call_control_id) {
      await telnyx("POST", `/calls/${log.peer_call_control_id}/actions/hangup`, {}).catch(() => {});
    }
  } else if (state?.purpose === "click_to_call_legB") {
    const log = await findCallLogByControlId(state.legA_call_control_id);
    if (log && !log.answered_at) {
      await telnyx("POST", `/calls/${state.legA_call_control_id}/actions/hangup`, {}).catch(() => {});
    }
  }

  // Inbound forwarding: the transfer's destination leg dropped without an answer, so nobody
  // picked up the cell while the caller is still on the line in ringback.
  if (await handleForwardNoAnswer({ payload, state })) return;

  const log = await findCallLogByControlId(ccid)
    || (state?.legA_call_control_id ? await findCallLogByControlId(state.legA_call_control_id) : null);
  if (!log) return;

  const ended = new Date();
  const wasAnswered = !!log.answered_at;
  const alreadyEnded = !!log.ended_at;             // duplicate hangup -> never notify twice
  const nextStatus = wasAnswered ? "answered" : (log.status === "voicemail" ? "voicemail" : "missed");
  const closingPatch = {
    status: nextStatus,
    ended_at: ended.toISOString(),
    duration_seconds: wasAnswered
      ? Math.max(0, Math.round((ended - new Date(log.answered_at)) / 1000))
      : (nextStatus === "voicemail" ? (log.duration_seconds || 0) : 0),
  };
  await base44.asServiceRole.entities.CallLog.update(log.id, closingPatch);
  // The thread's snippet follows the closed call ("Missed call", "Outgoing call - 4:32", ...).
  await refreshFromCall(base44, { ...log, ...closingPatch });

  // A voicemail was left -> tell the shop, once, on the first close of the row.
  if (log.direction === "inbound" && nextStatus === "voicemail" && !alreadyEnded) {
    await notifyVoicemail(log);
  }

  // Missed inbound -> courtesy text-back. A voicemail means the caller already reached us and
  // left a message, so a "sorry we missed you" text would just be noise.
  if (log.direction === "inbound" && !wasAnswered && nextStatus !== "voicemail") {
    const profiles = rowsOf(await base44.asServiceRole.entities.CommsProfile.filter(
      { organization_id: log.organization_id }, { limit: 1 },
    ));
    const profileRow = profiles[0];
    if (profileRow?.missed_call_textback_enabled && profileRow.missed_call_message) {
      await base44.asServiceRole.functions.invoke("sendSms", {
        organization_id: log.organization_id, to: log.from_e164,
        body: profileRow.missed_call_message, conversation_id: log.conversation_id,
        customer_id: log.customer_id, automation_trigger: "missed_call",
      });
    }
  }
}

// ---------------------------------------------------------------------------
// Handler: recording saved — store the recording URL on the call
// ---------------------------------------------------------------------------
async function handleRecordingSaved({ payload }) {
  const url = payload.recording_urls?.mp3 || payload.public_recording_urls?.mp3 || null;
  const ccid = payload.call_control_id;
  const session = payload.call_session_id;
  console.log("recording.saved", {
    recording_id: payload.recording_id || null,
    ccid,
    session,
    url,
  });

  // Session id FIRST: the inbound transfer flow leaves several legs that share the session but
  // carry different call_control_ids. The CallLog keeps the ORIGINAL inbound leg's id, while
  // record_start runs on the voicemail leg — so a control-id match alone misses every time.
  let log = await findLogBySession(session);
  let matchedBy = log ? "session" : null;
  if (!log) {
    log = await findCallLogByControlId(ccid);
    matchedBy = log ? "control_id" : null;
  }
  if (!log) {
    console.log("recording.saved: no match", { recording_id: payload.recording_id || null, ccid, session });
    return;
  }

  // The payload's URLs are pre-signed and expire in 10 minutes (and are sometimes absent), so when
  // they are missing ask Telnyx for the recording directly. Its presence is what shows the Play
  // control; the player itself always resolves a fresh link at playback time.
  let finalUrl = url;
  let secs = recordingSeconds(payload);
  if (!finalUrl) {
    const fetched = await recordingDownloadUrl({
      recordingId: payload.recording_id, sessionId: session,
    }).catch(() => null);
    finalUrl = fetched?.url || null;
    if (!secs) secs = fetched?.durationSeconds || 0;
  }

  // Both fields hold the URL so whichever one the UI reads finds the recording.
  const patch = finalUrl ? { recording_url: finalUrl, voicemail_url: finalUrl } : {};
  // A voicemail's length is how long the message is, so the row can read "Voicemail · 0:23".
  if (secs > 0 && (log.status === "voicemail" || !log.duration_seconds)) {
    patch.duration_seconds = secs;
  }
  if (Object.keys(patch).length === 0) {
    console.log("recording.saved: no url available", { call_log_id: log.id });
    return;
  }
  await base44.asServiceRole.entities.CallLog.update(log.id, patch);
  console.log("recording.saved mapped", {
    call_log_id: log.id,
    matched_by: matchedBy,
    status: log.status,
    duration_seconds: patch.duration_seconds ?? null,
  });
}

function recordingSeconds(payload) {
  const fromTimestamps = secondsBetween(payload.recording_started_at, payload.recording_ended_at);
  if (fromTimestamps > 0) return fromTimestamps;
  const millis = Number(payload.duration_millis);
  return Number.isFinite(millis) && millis > 0 ? Math.round(millis / 1000) : 0;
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

// client_state is base64(JSON) set by startCall / the forward + gather steps.
function decodeClientState(clientState) {
  if (!clientState) return null;
  try {
    return JSON.parse(b64Decode(clientState));
  } catch {
    return null;
  }
}

async function findCallLogByControlId(callControlId) {
  if (!callControlId) return null;
  const rows = rowsOf(await base44.asServiceRole.entities.CallLog.filter(
    { call_control_id: callControlId }, { limit: 1 },
  ));
  return rows[0] || null;
}

async function updateCallLogByControlId(callControlId, patch) {
  const log = await findCallLogByControlId(callControlId);
  if (!log) return;
  await base44.asServiceRole.entities.CallLog.update(log.id, patch);
  // Keep the thread's last-activity preview in step with the call's new status.
  await refreshFromCall(base44, { ...log, ...patch });
}

async function loadCommsProfile(organization_id) {
  const rows = rowsOf(await base44.asServiceRole.entities.CommsProfile.filter(
    { organization_id }, { limit: 1 },
  ));
  return rows[0] || null;
}

// ---------------------------------------------------------------------------
// Inbound forwarding: transfer not answered -> FabTrack voicemail
// ---------------------------------------------------------------------------
// The inbound transfer cancels its destination leg (CANCEL/487) at timeout_secs and leaves the
// original call active in ringback, so this hangup is the signal to take over. Three shapes are
// covered, because the exact one Telnyx reports can vary by leg:
//   1. destination hangup tagged with our client_state (inbound_transfer / inbound_forward_legB)
//   2. destination hangup with no usable state -> match the inbound call by call_session_id
//   3. anything else -> ignore (our own legs fall through to normal hangup handling)
// Returns true when it handled the event (the caller is no longer waiting in ringback).
async function handleForwardNoAnswer({ payload, state }) {
  const ccid = payload.call_control_id;

  // Click-to-call legs have their own teardown path.
  if (state?.purpose === "click_to_call_legA" || state?.purpose === "click_to_call_legB") return false;

  const forwardLeg =
    (state?.purpose === "inbound_transfer" || state?.purpose === "inbound_forward_legB") &&
    !!state.inbound_leg && state.inbound_leg !== ccid;

  let inLog = forwardLeg ? await findCallLogByControlId(state.inbound_leg) : null;
  if (!inLog) {
    // Only an untracked leg can be the transfer destination; our own legs keep normal handling.
    if (await findCallLogByControlId(ccid)) return false;
    inLog = await findInboundLogBySession(payload.call_session_id);
  }
  if (!inLog) return false;

  // A real pickup, an earlier voicemail, or a caller who already hung up -> nothing to do.
  if (inLog.answered_at || inLog.ended_at || ["answered", "voicemail"].includes(inLog.status)) {
    return true;
  }

  await takeOverForVoicemail(inLog);
  return true;
}

async function findInboundLogBySession(sessionId) {
  if (!sessionId) return null;
  const rows = rowsOf(await base44.asServiceRole.entities.CallLog.filter(
    { call_session_id: sessionId, direction: "inbound" }, { limit: 1 },
  ));
  return rows[0] || null;
}

// Every leg of one call shares the session id, so this finds the CallLog whichever leg answered.
async function findLogBySession(sessionId) {
  if (!sessionId) return null;
  const rows = rowsOf(await base44.asServiceRole.entities.CallLog.filter(
    { call_session_id: sessionId }, { sort: "-created_date", limit: 1 },
  ));
  return rows[0] || null;
}

// Answer the still-ringing inbound leg and hand it to voicemail. The greeting and recording start
// on its call.answered (tagged inbound_voicemail), so nothing is spoken before the leg is
// confirmed answered. The recording lands on this same inbound CallLog (handleRecordingSaved
// matches by call_control_id), so its Play link works. Voicemail records regardless of
// CommsProfile.recording_enabled — that flag is for live calls.
async function takeOverForVoicemail(inLog) {
  const inboundLeg = inLog.call_control_id;
  const profile = await loadCommsProfile(inLog.organization_id);

  // Voicemail off -> end the call rather than leave the caller in ringback. The inbound hangup
  // logs it missed and runs the text-back.
  if (profile?.voicemail_enabled === false) {
    await telnyx("POST", `/calls/${inboundLeg}/actions/hangup`, {}).catch(() => {});
    return;
  }

  const clientState = b64Encode(JSON.stringify({
    purpose: "inbound_voicemail",
    call_log_id: inLog.id,
    organization_id: inLog.organization_id,
  }));

  const answered = await answerInboundLeg(inboundLeg, clientState);

  if (answered?.ok !== false) {
    // Claim the call now so a late hangup still closes it as voicemail, not missed.
    await base44.asServiceRole.entities.CallLog.update(inLog.id, { status: "voicemail" });
  await refreshFromCall(base44, { ...inLog, status: "voicemail" });
    return;
  }

  // Answer rejected: either the transfer already answered the leg (its call.answered fired
  // before we could tag it) or the caller is gone. Speaking is the test — if that fails too,
  // hang up so the caller is never left in ringback.
  const spoke = await telnyx("POST", `/calls/${inboundLeg}/actions/speak`, {
    payload: await voicemailGreeting(profile, inLog.organization_id),
    voice: "female", language: "en-US",
  }).catch(() => ({ ok: false }));
  if (spoke?.ok === false) {
    console.error("voicemail: answer and speak both failed, hanging up", { inboundLeg });
    await telnyx("POST", `/calls/${inboundLeg}/actions/hangup`, {}).catch(() => {});
    return;
  }
  console.log("voicemail: leg already answered, greeting sent", { inboundLeg });
  await base44.asServiceRole.entities.CallLog.update(inLog.id, { status: "voicemail" });
  await refreshFromCall(base44, { ...inLog, status: "voicemail" });
  // The answer was refused because the leg was already up, so no call.answered will arrive to
  // start the recording: record here on the same leg.
  await startVoicemailRecording(inboundLeg, inLog);
}

// The transfer's cancellation and this answer can cross in flight, so one short retry before we
// give up on the leg.
async function answerInboundLeg(inboundLeg, clientState) {
  let res = await telnyx("POST", `/calls/${inboundLeg}/actions/answer`, { client_state: clientState })
    .catch(() => ({ ok: false }));
  if (res?.ok === false) {
    await new Promise((r) => setTimeout(r, 500));
    res = await telnyx("POST", `/calls/${inboundLeg}/actions/answer`, { client_state: clientState })
      .catch(() => ({ ok: false }));
  }
  if (res?.ok === false) {
    console.error("voicemail: answer failed", { inboundLeg, body: res.body });
  } else {
    console.log("voicemail: inbound leg answered, awaiting call.answered", { inboundLeg });
  }
  return res;
}

// Record FIRST, then speak, both on the leg from the answered event. Recording must never wait on
// a later event: if the greeting fails or speak.ended never arrives, the message is still captured.
// The greeting ends up at the head of the audio, which is fine. Status stays "voicemail" and
// answered_at is never set, so the call is not logged as answered and gets no missed-call text-back.
async function startGreetingAndRecording(inLog) {
  const profile = await loadCommsProfile(inLog.organization_id);
  await base44.asServiceRole.entities.CallLog.update(inLog.id, { status: "voicemail" });
  await refreshFromCall(base44, { ...inLog, status: "voicemail" });

  const ccid = inLog.call_control_id;
  const greeting = await voicemailGreeting(profile, inLog.organization_id);
  await startVoicemailRecording(ccid, inLog);   // logs its own request + response

  const clientState = b64Encode(JSON.stringify({
    purpose: "inbound_voicemail",
    call_log_id: inLog.id,
    organization_id: inLog.organization_id,
  }));
  const spoke = await telnyx("POST", `/calls/${ccid}/actions/speak`, {
    payload: greeting,
    voice: "female", language: "en-US",
    client_state: clientState,
  }).catch(() => ({ ok: false }));

  console.log("voicemail: greeting speak", { ccid, ok: spoke?.ok, status: spoke?.status ?? null });
}

// record_start on the answered inbound leg. Request and response are logged both ways so the next
// test shows whether Telnyx accepted it, and why not when it did not.
async function startVoicemailRecording(ccid, log) {
  const body = { format: "mp3", channels: "single", play_beep: true, max_length: 120 };
  console.log("voicemail: record_start request", { ccid, call_log_id: log?.id || null, body });

  // The leg can still be settling in Telnyx's view the instant call.answered arrives, so retry a
  // couple of times before giving up. Every attempt logs its status and body.
  let res = null;
  for (const [attempt, delayMs] of [[1, 0], [2, 600], [3, 1500]]) {
    if (delayMs) await new Promise((r) => setTimeout(r, delayMs));
    res = await telnyx("POST", `/calls/${ccid}/actions/record_start`, body)
      .catch((e) => ({ ok: false, status: null, body: String(e) }));
    console.log(`voicemail: record_start attempt ${attempt}`, {
      ccid, ok: res?.ok, status: res?.status ?? null, body: res?.body ?? null,
    });
    if (res?.ok) break;
  }
  if (res?.ok === false) {
    console.error("voicemail: record_start failed on every attempt", {
      ccid, status: res?.status ?? null, body: res?.body ?? null,
    });
  }
  return res;
}

async function voicemailGreeting(profile, organization_id) {
  const custom = (profile?.voicemail_greeting_text || "").trim();
  if (custom) return custom;
  const orgs = rowsOf(await base44.asServiceRole.entities.Organization.filter(
    { id: profile?.organization_id || organization_id }, { limit: 1 },
  ));
  const name = orgs[0]?.name || "our shop";
  return `You've reached ${name}. Sorry we missed you. Please leave your name, your number, and a short message after the tone.`;
}

// ---------------------------------------------------------------------------
// New-voicemail notification (text + email) — fired once per voicemail
// ---------------------------------------------------------------------------
async function notifyVoicemail(log) {
  try {
    const profile = await loadCommsProfile(log.organization_id);
    if (!profile) return;
    const wantSms = profile.voicemail_notify_sms !== false;
    const wantEmail = profile.voicemail_notify_email !== false;
    if (!wantSms && !wantEmail) return;

    const customer = log.customer_id
      ? await base44.asServiceRole.entities.Customer.get(log.customer_id).catch(() => null)
      : null;
    const caller = displayPhone(log.from_e164);
    const who = customer?.name ? `${caller} (${customer.name})` : caller;
    const when = new Date(log.started_at || Date.now()).toLocaleString("en-US", {
      timeZone: "America/Denver",
      month: "short", day: "numeric", hour: "numeric", minute: "2-digit",
    });
    const link = `https://fab-track.io/call-logs?call=${log.id}`;
    // The recording is usually saved a moment after the call ends; when it is already there, say so.
    const recording = log.recording_url || log.voicemail_url || null;
    const body = `New voicemail from ${who} at ${when}.`
      + (recording ? ` Recording: ${recording}` : "")
      + ` Listen in FabTrack: ${link}`;

    if (wantSms) {
      const phoneNumber = log.phone_number_id
        ? await base44.asServiceRole.entities.TwilioPhoneNumber.get(log.phone_number_id).catch(() => null)
        : null;
      const to = normalizeE164(profile.voicemail_notify_number)
        || normalizeE164((phoneNumber?.forward_to_numbers || [])[0]);
      if (!to) {
        console.log("voicemail notify: no text recipient", { call_log_id: log.id });
      } else {
        // sendSms gates on comms_status, so this starts delivering the moment texting is live.
        const res = await base44.asServiceRole.functions.invoke("sendSms", {
          organization_id: log.organization_id, to, body,
          automation_trigger: "voicemail",
        }).catch((e) => ({ data: { sent: false, reason: String(e) } }));
        console.log("voicemail notify: sms", { to, result: res?.data || null });
      }
    }

    if (wantEmail) {
      const orgs = rowsOf(await base44.asServiceRole.entities.Organization.filter(
        { id: log.organization_id }, { limit: 1 },
      ));
      let to = (profile.voicemail_notify_email_addr || orgs[0]?.email || "").trim();
      if (!to) to = await defaultNotifyEmail(log.organization_id);
      if (!to) {
        console.log("voicemail notify: no email recipient", { call_log_id: log.id });
      } else {
        await sendVoicemailEmail({
          organization_id: log.organization_id, to,
          subject: `New voicemail from ${who}`, body,
        });
      }
    }
  } catch (e) {
    console.error("voicemail notify failed", String(e));
  }
}

// No address configured -> the shop owner, then an admin, so the email never goes nowhere.
async function defaultNotifyEmail(organization_id) {
  for (const role of ["owner", "admin"]) {
    const rows = rowsOf(await base44.asServiceRole.entities.User.filter(
      { organization_id, role },
    ));
    if (rows[0]?.email) return rows[0].email;
  }
  return null;
}

// Sends through the shop's connected shared inbox — the same Gmail account conversations use.
async function sendVoicemailEmail({ organization_id, to, subject, body }) {
  const accounts = rowsOf(await base44.asServiceRole.entities.EmailAccount.filter(
    { organization_id, account_type: "shared", status: "connected" }, { limit: 1 },
  ));
  const account = accounts[0];
  if (!account?.refresh_token) {
    console.log("voicemail notify: no connected shared inbox, email skipped", { organization_id, to });
    return;
  }
  const token = await ensureValidToken(
    account, Deno.env.get("GOOGLE_OAUTH_CLIENT_ID"), Deno.env.get("GOOGLE_OAUTH_CLIENT_SECRET"),
  );
  if (token.expiry) {
    await base44.asServiceRole.entities.EmailAccount.update(account.id, {
      access_token: token.access_token, token_expiry: token.expiry,
    });
  }
  const raw = buildRawEmail({
    fromName: account.display_name || null,
    fromEmail: account.email,
    toEmail: to,
    subject,
    body,
  });
  const sent = await sendGmailMessage(token.access_token, raw);
  console.log("voicemail notify: email sent", { to, from: account.email, id: sent?.id || null });
}

// (801) 210-9103 style, for messages a person reads.
function displayPhone(e164) {
  const d = String(e164 || "").replace(/\D/g, "");
  if (d.length === 11 && d.startsWith("1")) return `(${d.slice(1, 4)}) ${d.slice(4, 7)}-${d.slice(7)}`;
  if (d.length === 10) return `(${d.slice(0, 3)}) ${d.slice(3, 6)}-${d.slice(6)}`;
  return e164 || "unknown caller";
}

function secondsBetween(startIso, endIso) {
  if (!startIso || !endIso) return 0;
  const start = new Date(startIso);
  const end = new Date(endIso);
  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) return 0;
  return Math.max(0, Math.round((end - start) / 1000));
}

function b64ToBytes(b64) {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}