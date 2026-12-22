import { createClientFromRequest } from 'npm:@base44/sdk@0.8.25';
import { recordActivity, resolveConversation } from '../../shared/conversations.ts';

const STAGE_QUEUE_MAP = {
  "New Lead": "New Lead Response",
  "Estimate Sent": "Estimate Sent",
  "Deposit Received / Sale Won": "Deposit Received / Sale Won",
  "On Deck for Measure": "Measure Appointment Scheduling",
  "Install in Progress / Not Complete": "Install Date Confirmation",
  "Install Complete": "Install Complete",
  "2nd Half Invoice Sent": "Invoice Sent",
  "10 Days Overdue": "Payment Reminder (10 Days Overdue)",
};

// Render the template's sms_body with this job's real values (merge fields).
async function renderSmsBody(base44, text, { job, customer, origin }) {
  if (!text) return "";

  const list = async (promise) => {
    try {
      const res = await promise;
      return Array.isArray(res) ? res : (res?.items || []);
    } catch (e) {
      console.log("renderSmsBody: lookup failed", e.message);
      return [];
    }
  };
  const [orgs, estimates, invoices] = await Promise.all([
    job.organization_id
      ? list(base44.asServiceRole.entities.Organization.filter({ id: job.organization_id }))
      : Promise.resolve([]),
    list(base44.asServiceRole.entities.Estimate.filter({ job_id: job.id })),
    list(base44.asServiceRole.entities.Invoice.filter({ job_id: job.id })),
  ]);
  const latest = (rows) => rows.slice().sort((a, b) => String(b.created_date || "").localeCompare(String(a.created_date || "")))[0] || null;
  const org = orgs[0] || null;
  const estimate = latest(estimates);
  const invoice = latest(invoices);

  const money = (v) => (v == null ? "" : `$${Number(v).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`);
  const firstName = (customer?.first_name || customer?.name || job.customer_name || "").split(" ")[0] || "there";
  const installDate = job.expected_install_date
    ? new Date(job.expected_install_date).toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric" })
    : "";

  const values = {
    customer_first_name: firstName,
    job_name: job.job_name || "",
    job_number: job.job_number || "",
    estimate_amount: money(estimate?.total),
    estimate_link: estimate?.share_token ? `${origin}/estimate-view/${estimate.share_token}` : "",
    invoice_number: invoice?.invoice_number || "",
    invoice_amount: money(invoice?.total),
    invoice_due_date: invoice?.due_date || "",
    invoice_link: invoice?.share_token ? `${origin}/invoice-view/${invoice.share_token}` : "",
    deposit_amount: invoice?.invoice_type === "Deposit" ? money(invoice?.total) : "",
    balance_due: money(invoice?.balance_due),
    install_date: installDate,
    install_time: job.install_time || "",
    installer_name: job.installer_name || "",
    sender_name: job.assigned_rep_name || job.assigned_estimator_name || "",
    company_phone: org?.phone || "",
    company_name: org?.name || "",
  };

  const out = text.replace(/\{([a-z_]+)\}/gi, (match, key) => (key in values ? values[key] : match));
  // Drop anything we could not resolve so the customer never sees raw placeholders.
  return out
    .replace(/\{[a-z_]+\}/gi, "")
    .replace(/[ \t]{2,}/g, " ")
    .replace(/\s*[:—–-]\s*([.,!?])/g, "$1")
    .replace(/\s+([.,!?:])/g, "$1")
    .replace(/([.,!?])\s*([.,!?])/g, "$1")
    .replace(/\s{2,}/g, " ")
    .trim();
}

Deno.serve(async (req) => {
  try {
    const base44 = createClientFromRequest(req);
    const body = await req.json();

    const job_id = body.job_id || body.event?.entity_id || body.data?.id;
    const stage = body.stage || body.data?.stage;

    if (!job_id || !stage) return Response.json({ ok: true, skipped: true, reason: "no job_id or stage" });

    const templateName = STAGE_QUEUE_MAP[stage];
    if (!templateName) return Response.json({ ok: true, skipped: true, reason: "no template for this stage" });

    // Look up the template
    const templates = await base44.asServiceRole.entities.MessageTemplate.filter({ name: templateName });
    const template = templates[0];
    if (!template) return Response.json({ ok: true, skipped: true, reason: "template not found: " + templateName });

    // Get job details
    const jobs = await base44.asServiceRole.entities.Job.filter({ id: job_id });
    const job = jobs[0];
    if (!job) return Response.json({ ok: false, reason: "job not found" });

    // Check for existing queued message for this job + stage to avoid duplicates
    const existing = await base44.asServiceRole.entities.CommMessage.filter({ job_id, status: "queued", template_name: templateName });
    if (existing.length > 0) return Response.json({ ok: true, skipped: true, reason: "already queued" });

    // Default channel preference: SMS if both available
    const channel = template.channel === "Email" ? "Email" : "SMS";

    // SMS (or Both with an sms_body): send now instead of leaving it queued.
    // sendSms enforces the active-comms + opt-out gates; a refusal is logged, never thrown.
    const wantsSms = template.channel === "SMS" || (template.channel === "Both" && template.sms_body);
    if (wantsSms) {
      // Don't text the same stage template twice for one job.
      const prior = await base44.asServiceRole.entities.CommMessage.filter({ job_id: job.id, template_name: template.name });
      if (prior.some((m) => ["queued", "sent", "delivered", "received"].includes(m.status))) {
        return Response.json({ ok: true, skipped: true, reason: "already sent for this stage" });
      }

      const customers = await base44.asServiceRole.entities.Customer.filter({ id: job.customer_id });
      const customer = customers[0] || null;
      const to = customer?.phone_e164 || job.lead_customer_phone || "";
      const origin = req.headers.get("X-Base44-App-Url") || "https://fab-track.io";
      const smsBody = await renderSmsBody(base44, template.sms_body || "", { job, customer, origin });

      let result = {};
      try {
        const res = await base44.asServiceRole.functions.invoke("sendSms", {
          to,
          body: smsBody,
          organization_id: job.organization_id,
          conversation_id: null,
          customer_id: job.customer_id || null,
          job_id: job.id,
          automation_trigger: stage,
        });
        result = res?.data ?? res ?? {};
      } catch (e) {
        // sendSms answers 4xx for bad input (e.g. no number on file) — treat as a refusal.
        result = { sent: false, reason: e?.response?.data?.reason || e.message };
      }

      if (result.sent) {
        return Response.json({ ok: true, sent: true, provider_message_id: result.provider_message_id, template: templateName });
      }

      // Blocked by a compliance gate or the provider: record the reason and carry on.
      const failedThread = await recordActivity(base44, {
        organization_id: job.organization_id,
        customer_id: job.customer_id || null,
        phone: to || null,
        contact_name: job.customer_name || null,
        job_number: job.job_number || null,
        job_name: job.job_name || null,
        channel: "SMS",
        direction: "outbound",
        preview: smsBody,
      });
      await base44.asServiceRole.entities.CommMessage.create({
        organization_id: job.organization_id,
        conversation_id: failedThread.id,
        job_id: job.id,
        job_number: job.job_number,
        job_name: job.job_name,
        customer_id: job.customer_id || null,
        customer_name: job.customer_name,
        channel: "SMS",
        direction: "outbound",
        status: "failed",
        provider: "telnyx",
        to_name: job.customer_name,
        to_phone: to,
        body: smsBody,
        template_id: template.id,
        template_name: template.name,
        error_message: result.reason || "not sent",
        automation_trigger: stage,
      });
      return Response.json({ ok: true, sent: false, reason: result.reason || "not sent", template: templateName });
    }

    const body_text = channel === "SMS" ? (template.sms_body || template.email_body) : (template.email_body || template.sms_body);

    // A queued draft belongs to the contact's thread but does not move it to the top.
    const queuedThread = await resolveConversation(base44, {
      organization_id: job.organization_id,
      customer_id: job.customer_id || null,
      phone: job.lead_customer_phone || null,
      email: job.lead_customer_email || null,
      contact_name: job.customer_name || null,
    });

    await base44.asServiceRole.entities.CommMessage.create({
      organization_id: job.organization_id,
      conversation_id: queuedThread.id,
      job_id: job.id,
      job_number: job.job_number,
      job_name: job.job_name,
      customer_name: job.customer_name,
      channel,
      status: "queued",
      to_name: job.customer_name,
      to_phone: job.lead_customer_phone || "",
      to_email: job.lead_customer_email || "",
      subject: template.subject || "",
      body: body_text || "",
      template_id: template.id,
      template_name: template.name,
      queued_at: new Date().toISOString(),
    });

    return Response.json({ ok: true, queued: templateName });
  } catch (error) {
    return Response.json({ error: error.message }, { status: 500 });
  }
});