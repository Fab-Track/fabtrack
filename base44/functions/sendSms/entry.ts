// sendSms — outbound SMS/MMS through Telnyx for a single organization.
// Same patterns as telnyxWebhook: per-request client, paged queries read .items,
// identical E.164 normalization, all DB writes scoped to organization_id.
//
// Compliance gates (both must pass or nothing is sent):
//   1. The org's CommsProfile must have comms_status === "active".
//   2. No ContactConsent row for (organization_id, phone_e164) may be "opted_out".
//
// Required Base44 secrets: TELNYX_API_KEY.

import { createClientFromRequest } from 'npm:@base44/sdk@0.8.54';
import { normalizeE164, rowsOf, json } from '../../shared/telnyx.ts';
import { recordActivity } from '../../shared/conversations.ts';

const TELNYX_API = "https://api.telnyx.com/v2";

export default async function (req) {
  try {
    const base44 = createClientFromRequest(req);

    const body = await req.json().catch(() => ({}));
    const to = body.to;
    const text = body.body;
    const attachments = Array.isArray(body.attachments) ? body.attachments : [];
    if (!to) return json({ sent: false, reason: "missing 'to'" }, 400);
    if (!text && attachments.length === 0) {
      return json({ sent: false, reason: "missing 'body'" }, 400);
    }

    // Organization: the signed-in user's org when there is one, else the caller's param.
    const user = await base44.auth.me().catch((e) => (e.status === 401 ? null : Promise.reject(e)));
    const organization_id = user?.organization_id || body.organization_id;
    if (!organization_id) return json({ sent: false, reason: "missing organization_id" }, 400);

    const toE164 = normalizeE164(to);
    if (!toE164) return json({ sent: false, reason: "invalid 'to' number" }, 400);

    // Gate 1: communications must be live for this org.
    const profiles = rowsOf(await base44.asServiceRole.entities.CommsProfile.filter(
      { organization_id }, { limit: 1 },
    ));
    const profile = profiles[0];
    if (!profile || profile.comms_status !== "active") {
      return json({ sent: false, reason: "comms_not_active" }, 200);
    }

    // Gate 2: hard opt-out always wins.
    const consents = rowsOf(await base44.asServiceRole.entities.ContactConsent.filter(
      { organization_id, phone_e164: toE164 }, { limit: 1 },
    ));
    if (consents.length && consents[0].status === "opted_out") {
      return json({ sent: false, reason: "opted_out" }, 200);
    }

    // Sending number: the conversation's number when given, else the org's main active one.
    let phoneNumber = null;
    if (body.conversation_id) {
      const conv = await base44.asServiceRole.entities.Conversation.get(body.conversation_id)
        .catch((e) => (e.status === 404 ? null : Promise.reject(e)));
      if (conv?.phone_number_id) {
        phoneNumber = await base44.asServiceRole.entities.TwilioPhoneNumber.get(conv.phone_number_id)
          .catch((e) => (e.status === 404 ? null : Promise.reject(e)));
      }
    }
    if (!phoneNumber) {
      const numbers = rowsOf(await base44.asServiceRole.entities.TwilioPhoneNumber.filter(
        { organization_id, is_main: true, is_active: true }, { limit: 1 },
      ));
      phoneNumber = numbers[0] || null;
    }
    if (!phoneNumber?.phone_number) {
      return json({ sent: false, reason: "no_sending_number" }, 200);
    }

    // Media: Telnyx has to download each file, so a private upload is signed for this send.
    // The message keeps the private file URI so the thread can sign it again when displaying.
    const mediaUrls = [];
    for (const att of attachments) {
      const url = String(att?.url || "");
      if (!url) continue;
      if (/^https?:\/\//i.test(url)) {
        mediaUrls.push(url);
        continue;
      }
      const signed = await base44.asServiceRole.integrations.Core.CreateFileSignedUrl(
        { file_uri: url, expires_in: 3600 },
      ).catch(() => null);
      if (signed?.signed_url) mediaUrls.push(signed.signed_url);
    }
    if (attachments.length && !mediaUrls.length && !text) {
      return json({ sent: false, reason: "media_unavailable" }, 400);
    }

    // Send through Telnyx.
    const res = await fetch(`${TELNYX_API}/messages`, {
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
        ...(mediaUrls.length ? { media_urls: mediaUrls } : {}),
      }),
      signal: AbortSignal.timeout(15000),
    });

    const providerBody = await res.json().catch(() => ({}));
    if (!res.ok) {
      const detail = providerBody?.errors?.[0]?.detail || providerBody?.errors?.[0]?.title || `telnyx ${res.status}`;
      return json({ sent: false, reason: detail }, 502);
    }
    const providerMessageId = providerBody?.data?.id || null;

    // Maintain the canonical thread for this contact (one per customer, else per number).
    const sentAt = new Date().toISOString();
    const conversation = await recordActivity(base44, {
      organization_id,
      customer_id: body.customer_id || null,
      phone: toE164,
      phone_number_id: phoneNumber.id,
      contact_name: body.to_name || null,
      job_id: body.job_id || null,
      job_number: body.job_number || null,
      job_name: body.job_name || null,
      channel: "SMS",
      direction: "outbound",
      at: sentAt,
      preview: text || "[MMS]",
    });

    await base44.asServiceRole.entities.CommMessage.create({
      organization_id,
      conversation_id: conversation.id,
      customer_id: body.customer_id || null,
      job_id: body.job_id || null,
      job_number: body.job_number || null,
      job_name: body.job_name || null,
      channel: attachments.length ? "MMS" : "SMS",
      direction: "outbound",
      status: "queued",
      provider: "telnyx",
      provider_message_id: providerMessageId,
      from_phone: phoneNumber.phone_number,
      from_name: body.from_name || null,
      to_phone: toE164,
      to_name: body.to_name || null,
      sent_by_name: body.sent_by_name || null,
      body: text,
      attachments: attachments || [],
      automation_trigger: body.automation_trigger || null,
    });

    return json({ sent: true, provider_message_id: providerMessageId, conversation_id: conversation.id }, 200);
  } catch (error) {
    return json({ sent: false, reason: error.message }, 500);
  }
}