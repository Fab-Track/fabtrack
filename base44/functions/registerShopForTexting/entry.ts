// registerShopForTexting — registers ONE shop (organization) for A2P 10DLC texting.
//
// Telnyx endpoints used (confirmed against the current Telnyx API reference):
//   1. POST /v2/messaging_profiles        -> messaging profile (id = data.id)
//   2. POST /v2/10dlc/brand               -> 10DLC brand (data.brandId, data.identityStatus);
//      isReseller: true marks it registered by us on behalf of the shop. Brand status
//      webhooks point at telnyxWebhook, which patches brand_status / campaign_status later.
//   3. POST /v2/10dlc/campaignBuilder     -> campaign (data.campaignId, data.status);
//      usecase "LOW_VOLUME" is TCR's "Low Volume Mixed", with subUsecases for the shop's mix.
//
// Service-role client per request (no user session needed for the Telnyx calls themselves),
// but the caller must be an owner/admin of the organization being registered.
// Partial progress is saved on CommsProfile after each step, so a retry resumes instead of
// creating a second messaging profile / brand / campaign.

import { createClientFromRequest } from 'npm:@base44/sdk@0.8.54';
import { normalizeE164, rowsOf, json } from '../../shared/telnyx.ts';

const TELNYX_API = "https://api.telnyx.com/v2";
const WEBHOOK_URL = "https://fab-track.base44.app/functions/telnyxWebhook";

const DEFAULT_SUB_USECASES = ["CUSTOMER_CARE", "ACCOUNT_NOTIFICATION"];

const ENTITY_TYPES = {
  "private company": "PRIVATE_PROFIT",
  llc: "PRIVATE_PROFIT",
  corporation: "PRIVATE_PROFIT",
  "private for-profit": "PRIVATE_PROFIT",
  "private for profit": "PRIVATE_PROFIT",
  "public company": "PUBLIC_PROFIT",
  "public for-profit": "PUBLIC_PROFIT",
  "non-profit": "NON_PROFIT",
  nonprofit: "NON_PROFIT",
  government: "GOVERNMENT",
  "sole proprietor": "SOLE_PROPRIETOR",
};

export default async function (req) {
  try {
    const base44 = createClientFromRequest(req);

    const user = await base44.auth.me().catch((e) => (e.status === 401 ? null : Promise.reject(e)));
    if (!user) return json({ error: "Unauthorized" }, 401);

    const body = await req.json().catch(() => ({}));
    const organization_id = body.organization_id;
    if (!organization_id) return json({ error: "organization_id is required" }, 400);

    const roles = [user.role, ...(Array.isArray(user.roles) ? user.roles : [])].filter(Boolean);
    const isSuper = roles.includes("super_admin");
    const isOrgAdmin = roles.some((r) => r === "owner" || r === "admin") && user.organization_id === organization_id;
    if (!isSuper && !isOrgAdmin) {
      return json({ error: "Forbidden: only an owner or admin of this organization can register it" }, 403);
    }

    // ── Validate the onboarding form data ──
    const legal_name = String(body.legal_name || "").trim();
    const dba_name = String(body.dba_name || "").trim() || legal_name;
    const contact_email = String(body.contact_email || "").trim();
    const contact_name = String(body.contact_name || "").trim();
    const website = String(body.website || "").trim();
    const use_case = String(body.use_case || "").trim();
    const optin_description = String(body.optin_description || "").trim();
    const samples = (Array.isArray(body.sample_messages) ? body.sample_messages : [])
      .map((s) => String(s || "").trim())
      .filter(Boolean);

    const missing = [];
    if (!legal_name) missing.push("legal_name");
    if (!body.entity_type) missing.push("entity_type");
    if (!body.ein) missing.push("ein");
    if (!body.address) missing.push("address");
    if (!contact_name) missing.push("contact_name");
    if (!contact_email) missing.push("contact_email");
    if (!body.contact_phone) missing.push("contact_phone");
    if (!use_case) missing.push("use_case");
    if (!optin_description) missing.push("optin_description");
    if (samples.length < 2) missing.push("sample_messages (at least 2)");
    if (missing.length) return json({ error: `Missing required fields: ${missing.join(", ")}` }, 400);

    const address = parseAddress(body.address);
    if (!address) {
      return json({ error: "address must be a full US address in the form: street, city, STATE ZIP" }, 400);
    }

    const phone = normalizeE164(body.contact_phone);
    if (!phone) return json({ error: "contact_phone must be a valid US phone number" }, 400);

    const entityType = toEntityType(body.entity_type);
    if (entityType === "SOLE_PROPRIETOR") {
      return json({ error: "Sole proprietor brands need a separate registration flow; use a business entity type" }, 400);
    }

    const ein = normalizeEin(body.ein);
    if (!ein) return json({ error: "ein must be a 9-digit EIN (XX-XXXXXXX)" }, 400);

    const subUsecases = (Array.isArray(body.sub_usecases) ? body.sub_usecases : [])
      .map((s) => toEnum(s))
      .filter(Boolean);
    const finalSubUsecases = subUsecases.length ? subUsecases : DEFAULT_SUB_USECASES;

    // ── Load or create the org's CommsProfile and store the submitted fields ──
    const submitted = {
      organization_id,
      provider: "telnyx",
      legal_name,
      ein,
      entity_type: String(body.entity_type).trim(),
      address: String(body.address).trim(),
      website,
      contact_name,
      contact_email,
      use_case_description: use_case,
      sample_messages: samples,
      optin_description,
    };

    const existing = rowsOf(await base44.asServiceRole.entities.CommsProfile.filter(
      { organization_id }, { limit: 1 },
    ));
    let profile = existing[0];
    if (profile) {
      profile = await base44.asServiceRole.entities.CommsProfile.update(profile.id, submitted);
    } else {
      profile = await base44.asServiceRole.entities.CommsProfile.create({
        ...submitted,
        comms_status: "not_started",
      });
    }

    const result = {
      ok: true,
      organization_id,
      profile_id: profile.id,
      messaging_profile_id: profile.messaging_profile_id || null,
      brand_id: profile.brand_id || null,
      brand_status: profile.brand_status || null,
      campaign_id: profile.campaign_id || null,
      campaign_status: profile.campaign_status || null,
      comms_status: profile.comms_status || "not_started",
    };

    const save = (patch) => base44.asServiceRole.entities.CommsProfile.update(profile.id, patch);

    // ── Step 1: Messaging Profile ──
    if (!result.messaging_profile_id) {
      const res = await telnyx("/messaging_profiles", {
        name: dba_name.slice(0, 64),
        enabled: true,
        whitelisted_destinations: ["US", "CA"],
        webhook_url: WEBHOOK_URL,
      });
      if (!res.ok) return stepError(result, "messaging_profile", res);
      result.messaging_profile_id = res.data.id;
      await save({ messaging_profile_id: result.messaging_profile_id });
    }

    // ── Step 2: 10DLC Brand ──
    if (!result.brand_id) {
      const res = await telnyx("/10dlc/brand", {
        entityType,
        displayName: dba_name,
        companyName: legal_name,
        ein,
        phone,
        street: address.street,
        city: address.city,
        state: address.state,
        postalCode: address.postalCode,
        country: "US",
        email: contact_email,
        website: website || undefined,
        vertical: toVertical(body.vertical),
        isReseller: true,
        businessContactEmail: contact_email,
        webhookURL: WEBHOOK_URL,
      });
      if (!res.ok) return stepError(result, "brand", res);
      result.brand_id = res.data.brandId;
      result.brand_status = res.data.identityStatus || res.data.status || "PENDING";
      await save({ brand_id: result.brand_id, brand_status: result.brand_status });
    }

    // ── Step 3: 10DLC Campaign (Low Volume Mixed) ──
    if (!result.campaign_id) {
      const res = await telnyx("/10dlc/campaignBuilder", {
        brandId: result.brand_id,
        usecase: "LOW_VOLUME",
        subUsecases: finalSubUsecases,
        description: use_case,
        messageFlow: optin_description,
        helpMessage: `Reply HELP for help, or contact ${legal_name} at ${contact_email} or ${phone}. Reply STOP to opt out.`,
        optinKeywords: "START, YES, SUBSCRIBE",
        optoutKeywords: "STOP, UNSUBSCRIBE, CANCEL, QUIT",
        helpKeywords: "HELP, INFO",
        embeddedLink: true,
        embeddedPhone: false,
        numberPool: false,
        ageGated: false,
        directLending: false,
        subscriberOptin: true,
        subscriberOptout: true,
        subscriberHelp: true,
        ...sampleFields(samples),
      });
      if (!res.ok) return stepError(result, "campaign", res);
      result.campaign_id = res.data.campaignId;
      result.campaign_status = res.data.status || res.data.campaignStatus || "PENDING";
      await save({ campaign_id: result.campaign_id, campaign_status: result.campaign_status });
    }

    // ── Step 4: In review ──
    result.comms_status = result.comms_status === "active" ? "active" : "pending_review";
    await save({ comms_status: result.comms_status });

    return json(result, 200);
  } catch (error) {
    return json({ error: error.message }, 500);
  }
}

// ---------------------------------------------------------------------------
// Telnyx
// ---------------------------------------------------------------------------
async function telnyx(path, body) {
  const key = Deno.env.get("TELNYX_API_KEY");
  if (!key) return { ok: false, status: 500, error: "TELNYX_API_KEY is not set" };

  const res = await fetch(`${TELNYX_API}${path}`, {
    method: "POST",
    headers: { "Authorization": `Bearer ${key}`, "Content-Type": "application/json" },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(20000),
  });
  const payload = await res.json().catch(() => ({}));
  if (!res.ok) {
    const errors = payload?.errors?.map((e) => e.detail || e.title || e.code).filter(Boolean);
    const detail = Array.isArray(payload?.detail)
      ? payload.detail.map((d) => d.msg).filter(Boolean).join("; ")
      : payload?.detail;
    return {
      ok: false,
      status: res.status,
      error: String((errors && errors.length ? errors.join("; ") : detail) || payload?.message || `Telnyx returned ${res.status}`),
    };
  }
  return { ok: true, data: payload?.data || payload };
}

// Partial progress is already saved, so the UI can retry and resume at this step.
function stepError(result, step, res) {
  return json({
    ...result,
    ok: false,
    step,
    error: `Telnyx rejected the ${step.replace("_", " ")} step: ${res.error}`,
    telnyx_status: res.status,
  }, 502);
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------
function toEnum(value) {
  return String(value || "").trim().toUpperCase().replace(/[^A-Z0-9]+/g, "_").replace(/^_+|_+$/g, "");
}

function toEntityType(value) {
  const raw = String(value || "").trim();
  const mapped = ENTITY_TYPES[raw.toLowerCase()];
  if (mapped) return mapped;
  const enumValue = toEnum(raw);
  return enumValue || "PRIVATE_PROFIT";
}

function toVertical(value) {
  return toEnum(value) || "OTHER";
}

function normalizeEin(value) {
  const digits = String(value || "").replace(/\D/g, "");
  if (digits.length !== 9) return null;
  return `${digits.slice(0, 2)}-${digits.slice(2)}`;
}

function parseAddress(value) {
  const parts = String(value || "").split(",").map((s) => s.trim()).filter(Boolean);
  if (parts.length < 3) return null;
  const match = parts.slice(2).join(" ").match(/^([A-Za-z]{2})\s+(\d{5}(?:-\d{4})?)$/);
  if (!match) return null;
  return {
    street: parts[0],
    city: parts[1],
    state: match[1].toUpperCase(),
    postalCode: match[2],
  };
}

// campaignBuilder takes sample1..sample5
function sampleFields(samples) {
  const fields = {};
  samples.slice(0, 5).forEach((text, i) => { fields[`sample${i + 1}`] = text; });
  return fields;
}