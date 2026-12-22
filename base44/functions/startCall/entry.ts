// startCall — outbound click-to-call through Telnyx for a single organization.
// Sibling of sendSms: same per-request client, same shared helpers, all DB access
// scoped to organization_id, all writes through the service role (CallLog RLS denies users).
//
// Leg A rings the employee's cell (Employee.phone) from the shop's business number.
// The customer number travels in client_state so the webhook can bridge Leg B on answer.
//
// Organization: always derived server-side from the signed-in user. A client-supplied
// organization_id is ignored for user calls; it is only honoured for a service-role
// caller (no user session + platform service token), e.g. telnyxWebhook ring logic.
//
// Required Base44 secrets: TELNYX_API_KEY.

import { createClientFromRequest } from 'npm:@base44/sdk@0.8.54';
import { normalizeE164, json, b64Encode, telnyx } from '../../shared/telnyx.ts';
import { recordActivity } from '../../shared/conversations.ts';

export default async function (req) {
  try {
    const base44 = createClientFromRequest(req);

    const body = await req.json().catch(() => ({}));
    const { employee_id, to_customer_e164, phone_number_id = null,
            conversation_id = null, job_id = null, customer_id = null } = body;

    if (!employee_id) return json({ ok: false, error: "employee_id is required" }, 400);

    const organization_id = await resolveAuthedOrg(base44, req, body);
    if (!organization_id) return json({ ok: false, error: "unauthorized" }, 401);

    const toCustomer = normalizeE164(to_customer_e164);
    if (!toCustomer) return json({ ok: false, error: "invalid customer number" }, 400);
    // Must be a full dialable number: country code + 10 digits. Guards against inputs
    // that normalize to a short, valid-looking string (e.g. "+1XXXXXXXXXX" -> "+1").
    if (toCustomer.replace(/\D/g, "").length < 11) {
      return json({ ok: false, error: "invalid customer number" }, 400);
    }

    // Voice must be provisioned for this shop.
    const profiles = (await base44.asServiceRole.entities.CommsProfile.filter(
      { organization_id }, { limit: 1 },
    ))?.items || [];
    const profile = profiles[0];
    if (!profile?.voice_connection_id) {
      return json({ ok: false, error: "voice not configured for this shop" }, 200);
    }

    // Business number: the explicit number, else the conversation's number, else the shop's main active one.
    let bizNumber = null;
    if (phone_number_id) {
      bizNumber = await getOrNull(base44, "TwilioPhoneNumber", phone_number_id);
    } else if (conversation_id) {
      const conv = await getOrNull(base44, "Conversation", conversation_id);
      if (conv?.phone_number_id) bizNumber = await getOrNull(base44, "TwilioPhoneNumber", conv.phone_number_id);
    }
    if (!bizNumber) {
      const mains = (await base44.asServiceRole.entities.TwilioPhoneNumber.filter(
        { organization_id, is_main: true, is_active: true }, { limit: 1 },
      ))?.items || [];
      bizNumber = mains[0] || null;
    }
    if (!bizNumber?.phone_number || bizNumber.organization_id !== organization_id) {
      return json({ ok: false, error: "no business number available" }, 200);
    }

    // The employee must belong to the same shop; their cell is the ring-to number.
    const employee = await getOrNull(base44, "Employee", employee_id);
    if (employee?.organization_id !== organization_id) {
      return json({ ok: false, error: "employee not in this shop" }, 200);
    }
    const employeeCell = normalizeE164(employee?.phone);
    if (!employeeCell) return json({ ok: false, error: "your profile has no phone on file" }, 200);

    let customer_name = null;
    if (customer_id) {
      const customer = await getOrNull(base44, "Customer", customer_id);
      if (customer?.organization_id === organization_id) customer_name = customer.name || null;
    }

    // Canonical thread for this contact: one Conversation per customer, else per number.
    // The outbound call is the thread's newest activity.
    const conversation = await recordActivity(base44, {
      organization_id,
      customer_id,
      phone: toCustomer,
      phone_number_id: bizNumber.id,
      contact_name: customer_name,
      channel: "Call",
      direction: "outbound",
      preview: "Outgoing call",
    });

    const clientState = b64Encode(JSON.stringify({
      purpose: "click_to_call_legA",
      organization_id,
      business_number: bizNumber.phone_number,
      phone_number_id: bizNumber.id,
      to_customer_e164: toCustomer,
      customer_name,
      employee_id,
      conversation_id: conversation.id,
      job_id,
      customer_id,
      record: !!profile.recording_enabled,
      recording_announcement_text: profile.recording_announcement_text || null,
    }));

    // Leg A: ring the employee's cell.
    const resp = await telnyx("POST", "/calls", {
      connection_id: profile.voice_connection_id,
      to: employeeCell,
      from: bizNumber.phone_number,
      client_state: clientState,
    });
    if (!resp.ok) {
      return json({ ok: false, error: `telnyx error ${resp.status}`, detail: resp.body }, 502);
    }
    const legA = resp.body?.data;

    await base44.asServiceRole.entities.CallLog.create({
      organization_id,
      conversation_id: conversation.id,
      customer_id,
      job_id,
      initiated_by_employee_id: employee_id,
      phone_number_id: bizNumber.id,
      direction: "outbound",
      from_e164: bizNumber.phone_number,
      to_e164: toCustomer,
      call_control_id: legA?.call_control_id,
      call_session_id: legA?.call_session_id,
      status: "ringing",
      started_at: new Date().toISOString(),
    });

    return json({
      ok: true,
      call_control_id: legA?.call_control_id || null,
      call_session_id: legA?.call_session_id || null,
    }, 200);
  } catch (error) {
    return json({ ok: false, error: error.message }, 500);
  }
}

// Resolve the organization from the authenticated user. A service-role caller (no user
// session, platform service token on the request) may name the org; everyone else cannot.
async function resolveAuthedOrg(base44, req, body) {
  const user = await base44.auth.me().catch((e) => (e.status === 401 ? null : Promise.reject(e)));
  if (user?.organization_id) return user.organization_id;
  if (user) return null; // signed in but no org -> no scope
  const serviceCaller = !!req.headers.get("Base44-Service-Authorization");
  if (!serviceCaller) return null;
  return body.organization_id || null;
}

async function getOrNull(base44, entity, id) {
  if (!id) return null;
  return await base44.asServiceRole.entities[entity].get(id)
    .catch((e) => (e.status === 404 ? null : Promise.reject(e)));
}