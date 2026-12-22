import { createClientFromRequest } from 'npm:@base44/sdk@0.8.48';
import { sendOrgEmailViaResend } from '../../shared/email.js';
import { recordActivity, messagePreview } from '../../shared/conversations.ts';

// Unified per-org email sender.
// All customer-facing email call sites (estimates, invoices, signature alerts,
// invites) invoke this function. It reads the calling org's Resend config from
// AppSettings and sends via Resend. If the org hasn't configured their email,
// it returns a 403 with code 'email_not_configured' so the UI can prompt them.
//
// Body: { to, subject, html?, text?, html_body?, text_body?, reply_to?,
//         customer_id?, to_name?, job_id?, job_number?, job_name? }
// When the caller passes a customer or job, the send is also logged on that contact's
// canonical conversation with the job stamped, so it shows in the thread and on the job.

Deno.serve(async (req) => {
  try {
    const base44 = createClientFromRequest(req);
    const user = await base44.auth.me();
    if (!user) return Response.json({ error: 'Unauthorized' }, { status: 401 });
    if (!user.organization_id) {
      return Response.json({ error: 'No organization linked to your account' }, { status: 403 });
    }

    const body = await req.json();
    const { to, subject, reply_to, purpose, customer_id, to_name, job_id } = body;
    const html = body.html || body.html_body;
    const text = body.text || body.text_body;

    if (!to || !subject || (!html && !text)) {
      return Response.json({ error: 'to, subject, and html or text are required' }, { status: 400 });
    }

    const result = await sendOrgEmailViaResend(base44, user.organization_id, {
      to,
      subject,
      html,
      text,
      replyTo: reply_to || user.email || null,
      purpose,
    });

    if (!result.ok) {
      return Response.json(
        { ok: false, error: result.error, code: result.code },
        { status: result.status || 500 }
      );
    }

    // A send that started from a customer or job belongs on that conversation. A logging
    // failure must never turn a delivered email into an error.
    if (customer_id || job_id) {
      await logSentEmail(base44, user.organization_id, {
        to, subject, html, text, result, customer_id, to_name, job_id,
        job_number: body.job_number || null,
        job_name: body.job_name || null,
        sent_by_name: user.full_name || null,
      }).catch((err) => console.error('sendOrgEmail log failed', String(err)));
    }

    return Response.json({ ok: true, id: result.id, from: result.from });
  } catch (error) {
    return Response.json({ error: error.message }, { status: 500 });
  }
});

// Stamps the job on the message and records it on the contact's canonical thread.
async function logSentEmail(base44, organization_id, {
  to, subject, html, text, result, customer_id, to_name, job_id, job_number, job_name, sent_by_name,
}) {
  let jobNumber = job_number || null;
  let jobName = job_name || null;
  if (job_id && (!jobNumber || !jobName)) {
    const job = await base44.asServiceRole.entities.Job.get(job_id).catch(() => null);
    if (job && job.organization_id === organization_id) {
      jobNumber = jobNumber || job.job_number || null;
      jobName = jobName || job.job_name || null;
    }
  }

  const sentAt = new Date().toISOString();
  const conversation = await recordActivity(base44, {
    organization_id,
    customer_id: customer_id || null,
    email: to,
    contact_name: to_name || null,
    job_id: job_id || null,
    job_number: jobNumber,
    job_name: jobName,
    channel: 'Email',
    direction: 'outbound',
    at: sentAt,
    preview: messagePreview({ body: text || html || '', subject, channel: 'Email' }),
  });

  const fromMatch = /<([^>]+)>/.exec(result.from || '');
  await base44.asServiceRole.entities.CommMessage.create({
    organization_id,
    conversation_id: conversation.id,
    customer_id: customer_id || conversation.customer_id || null,
    customer_name: to_name || conversation.contact_name || null,
    job_id: job_id || null,
    job_number: jobNumber,
    job_name: jobName,
    channel: 'Email',
    direction: 'outbound',
    status: 'sent',
    to_email: to,
    to_name: to_name || '',
    from_email: fromMatch ? fromMatch[1] : (result.from || null),
    subject: subject || '(no subject)',
    body: text || html || '',
    sent_at: sentAt,
    provider: 'resend',
    provider_message_id: result.id || null,
    sent_by_name,
  });
}