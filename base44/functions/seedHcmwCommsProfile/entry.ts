// seedHcmwCommsProfile — run-once seed of the HCMW Telnyx CommsProfile.
// Service-role client, paged queries read .items (see telnyxWebhook).
// Idempotent: if a CommsProfile already exists for the organization, nothing is created.

import { createClientFromRequest } from 'npm:@base44/sdk@0.8.54';

const ORGANIZATION_ID = "6a3225a649d624e40824d9b6";

const PROFILE = {
  organization_id: ORGANIZATION_ID,
  provider: "telnyx",
  messaging_profile_id: "4001a23a-ac58-408c-8249-b946f236e76e",
  brand_id: "4b2001a2-3ade-b4b5-b58c-e60eb674e802",
  brand_status: "verified",
  campaign_id: "4b3001a2-4a61-694a-5e3d-0a9b48f1d250",
  campaign_status: "pending_review",
  comms_status: "pending_review",
  legal_name: "Twin City Designs LLC",
  entity_type: "Private Company",
  address: "144 Draper Ln, Provo, UT 84601",
  website: "https://highcountrymetalworks.com",
  contact_email: "info@highcountrymetalworks.com",
  use_case_description: "Customer Care and Account Notification messages for High Country Metal Works: estimate-ready notifications, job status updates, ready-for-install notices, invoice and payment-link messages, and two-way conversations with customers about their fabrication projects.",
  optin_description: "Customers provide their mobile number and check a texting-consent box on High Country Metal Works' quote-request and customer intake forms on highcountrymetalworks.com and in the FabTrack customer portal. Customers who request a quote by phone or in person give verbal consent, which staff record. Consent is not a condition of purchase.",
  sample_messages: [
    "High Country Metal Works: Hi John, your estimate for the stair railing is ready to review and approve: https://fab-track.io/e/abc123 Reply STOP to opt out.",
    "High Country Metal Works: Hi John, your railing project has moved into fabrication. We'll let you know when it's ready for install. Reply STOP to opt out.",
    "High Country Metal Works: Hi John, your invoice is ready. View and pay: https://fab-track.io/i/abc123 Reply STOP to opt out.",
    "High Country Metal Works: Thanks John — you're on the schedule for Tuesday at 9am. Reply if you need to change it. Reply STOP to opt out.",
  ],
};

function rowsOf(page) {
  if (Array.isArray(page)) return page;
  return page?.items || [];
}

export default async function (req) {
  try {
    const base44 = createClientFromRequest(req);

    const user = await base44.auth.me().catch((e) => (e.status === 401 ? null : Promise.reject(e)));
    if (!user) return Response.json({ error: "Unauthorized" }, { status: 401 });

    const roles = [user.role, ...(Array.isArray(user.roles) ? user.roles : [])].filter(Boolean);
    if (!roles.some((r) => ["admin", "owner", "super_admin"].includes(r))) {
      return Response.json({ error: "Forbidden: admin or owner only" }, { status: 403 });
    }

    const existing = rowsOf(await base44.asServiceRole.entities.CommsProfile.filter(
      { organization_id: ORGANIZATION_ID }, { limit: 1 },
    ));
    if (existing.length) {
      return Response.json({ created: false, id: existing[0].id }, { status: 200 });
    }

    const created = await base44.asServiceRole.entities.CommsProfile.create(PROFILE);
    return Response.json({ created: true, id: created.id }, { status: 200 });
  } catch (error) {
    return Response.json({ error: error.message }, { status: 500 });
  }
}