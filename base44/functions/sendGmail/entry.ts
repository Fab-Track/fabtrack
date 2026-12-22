import { createClientFromRequest } from 'npm:@base44/sdk@0.8.31';
import { ensureValidToken, buildRawEmail as buildConversationRawEmail, sendGmailMessage } from '../../shared/gmail.js';
import { recordActivity, messagePreview } from '../../shared/conversations.ts';

// Sends an email via Gmail using the correct connection based on routing rules.
// Body: {
//   to: string, subject: string, html_body: string, text_body?: string,
//   routing_type: "invoice" | "estimate" | "user_message" | "system",
//   sender_employee_id?: string   // required for routing_type="user_message"
// }

function buildRawEmail({ from, fromName, to, subject, htmlBody, textBody }) {
  const boundary = `boundary_${Date.now()}`;
  const headers = [
    `From: ${fromName ? `${fromName} <${from}>` : from}`,
    `Reply-To: ${from}`,
    `To: ${to}`,
    `Subject: ${subject}`,
    `MIME-Version: 1.0`,
    `Content-Type: multipart/alternative; boundary="${boundary}"`,
  ].join('\r\n');

  const parts = [
    `--${boundary}`,
    `Content-Type: text/plain; charset=UTF-8`,
    '',
    textBody || subject,
    `--${boundary}`,
    `Content-Type: text/html; charset=UTF-8`,
    '',
    htmlBody,
    `--${boundary}--`,
  ].join('\r\n');

  const raw = `${headers}\r\n\r\n${parts}`;
  return btoa(unescape(encodeURIComponent(raw))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

async function getValidToken(base44, type, employeeId, orgId) {
  // Tenant isolation: every lookup must be scoped to the caller's organization.
  if (!orgId) return { error: type === 'system' ? 'system_not_connected' : 'user_not_connected' };
  if (type === 'system') {
    const records = await base44.asServiceRole.entities.AppSettings.filter({ setting_key: 'gmail_system_sender', organization_id: orgId });
    if (!records.length) return { error: 'system_not_connected' };
    const rec = records[0];
    if (rec.system_sender_status !== 'connected') return { error: 'system_not_connected' };

    // Check expiry
    const expiry = rec.system_sender_token_expiry ? new Date(rec.system_sender_token_expiry) : null;
    if (!expiry || expiry <= new Date(Date.now() + 60000)) {
      // Refresh
      const refreshRes = await base44.functions.invoke('gmailRefreshToken', { type: 'system', organization_id: orgId });
      if (refreshRes.data?.error) return { error: 'system_expired' };
      return { token: refreshRes.data.access_token, from: rec.system_sender_email };
    }
    return { token: rec.system_sender_access_token, from: rec.system_sender_email };
  } else {
    // Per-user
    const emps = await base44.asServiceRole.entities.Employee.filter({ id: employeeId });
    if (!emps.length || !emps[0].gmail_connected) return { error: 'user_not_connected' };
    if (emps[0].organization_id !== orgId) return { error: 'user_not_connected' };
    const emp = emps[0];
    if (emp.gmail_token_status !== 'connected') return { error: 'user_expired', employee: emp };

    const expiry = emp.gmail_token_expiry ? new Date(emp.gmail_token_expiry) : null;
    if (!expiry || expiry <= new Date(Date.now() + 60000)) {
      const refreshRes = await base44.functions.invoke('gmailRefreshToken', { type: 'user', employee_id: employeeId });
      if (refreshRes.data?.error) return { error: 'user_expired', employee: emp };
      return { token: refreshRes.data.access_token, from: emp.gmail_connected_email || emp.assigned_comm_email };
    }
    return { token: emp.gmail_access_token, from: emp.gmail_connected_email || emp.assigned_comm_email };
  }
}

Deno.serve(async (req) => {
  try {
    const base44 = createClientFromRequest(req);
    const user = await base44.auth.me();
    if (!user) return Response.json({ error: 'Unauthorized' }, { status: 401 });

    const payload = await req.json();
    const {
      to, subject, html_body, text_body, routing_type, sender_employee_id,
      // In-thread email reply (from the Conversations composer)
      from_account_id, gmail_thread_id, in_reply_to_message_id,
      customer_id, customer_name, to_name, from_name,
    } = payload;
    const body_text = payload.body;

    if (!to || !subject) {
      return Response.json({ error: 'to and subject are required.' }, { status: 400 });
    }
    if (!from_account_id && !html_body) {
      return Response.json({ error: 'html_body is required.' }, { status: 400 });
    }

    if (!user.organization_id) {
      return Response.json({ error: 'Your account is not linked to an organization.' }, { status: 403 });
    }
    // Org display name for the From header
    const org = await base44.asServiceRole.entities.Organization.get(user.organization_id).catch(() => null);
    const orgName = org?.name || '';

    // ── Reply inside an existing conversation email thread ──────────────────
    // Sent from the shared inbox the thread lives on, preserving the Gmail thread
    // (threadId + In-Reply-To/References) and writing the outbound CommMessage at
    // once so it appears in the thread immediately. The scheduled sync dedupes on
    // gmail_message_id, so it is never shown twice.
    if (from_account_id) {
      const plainBody = body_text || text_body;
      if (!plainBody) {
        return Response.json({ error: 'body is required.' }, { status: 400 });
      }

      const account = await base44.asServiceRole.entities.EmailAccount
        .get(from_account_id)
        .catch((e) => (e.status === 404 ? null : Promise.reject(e)));
      if (!account || account.organization_id !== user.organization_id) {
        return Response.json({ error: 'Email account not found' }, { status: 404 });
      }
      if (account.status !== 'connected') {
        return Response.json({ error: 'Email account is not connected' }, { status: 400 });
      }

      // Personal inboxes: admins/owners always, otherwise individual email access must be on.
      if (account.account_type === 'employee') {
        const callerRoles = (user.roles || (user.role ? [user.role] : [])).map(r => String(r).toLowerCase());
        const isAdminCaller = callerRoles.some(r => ['admin', 'owner', 'super_admin'].includes(r));
        if (!isAdminCaller) {
          const senderEmp = await base44.asServiceRole.entities.Employee.filter({
            organization_id: user.organization_id,
            email: user.email,
          }).then(r => r[0] || null).catch(() => null);
          if (!senderEmp || !senderEmp.individual_email_enabled) {
            return Response.json({ error: 'Individual email access is not enabled for your account.' }, { status: 403 });
          }
        }
      }

      const convClientId = Deno.env.get('GOOGLE_OAUTH_CLIENT_ID');
      const convClientSecret = Deno.env.get('GOOGLE_OAUTH_CLIENT_SECRET');
      if (!convClientId || !convClientSecret) {
        return Response.json({ error: 'OAuth credentials not configured.' }, { status: 500 });
      }

      const tokenInfo = await ensureValidToken(account, convClientId, convClientSecret);
      if (tokenInfo.access_token !== account.access_token && tokenInfo.expiry) {
        await base44.asServiceRole.entities.EmailAccount.update(account.id, {
          access_token: tokenInfo.access_token,
          token_expiry: tokenInfo.expiry,
        });
      }

      const senderName = from_name || account.display_name || orgName;
      const rawEmail = buildConversationRawEmail({
        fromName: senderName,
        fromEmail: account.email,
        toEmail: to,
        subject,
        body: plainBody,
        inReplyTo: in_reply_to_message_id || undefined,
      });

      const sendResult = await sendGmailMessage(
        tokenInfo.access_token,
        rawEmail,
        gmail_thread_id || null
      );

      // Canonical thread: resolve-or-create the contact's Conversation, then stamp the message.
      const sentAt = new Date().toISOString();
      const conversation = await recordActivity(base44, {
        organization_id: user.organization_id,
        customer_id: customer_id || null,
        email: to,
        contact_name: to_name || customer_name || null,
        channel: 'Email',
        direction: 'outbound',
        at: sentAt,
        preview: messagePreview({ body: plainBody, subject, channel: 'Email' }),
      });

      const record = await base44.asServiceRole.entities.CommMessage.create({
        organization_id: user.organization_id,
        conversation_id: conversation.id,
        customer_id: customer_id || conversation.customer_id || null,
        customer_name: customer_name || null,
        channel: 'Email',
        direction: 'outbound',
        status: 'sent',
        to_email: to,
        to_name: to_name || '',
        from_email: account.email,
        from_name: senderName,
        subject,
        body: plainBody,
        sent_at: sentAt,
        gmail_message_id: sendResult.id || null,
        gmail_thread_id: sendResult.threadId || gmail_thread_id || null,
        email_account_id: account.id,
        sent_by_name: user.full_name,
      });

      return Response.json({
        ok: true,
        message_id: record.id,
        gmail_message_id: sendResult.id,
        thread_id: sendResult.threadId || gmail_thread_id || null,
        from: account.email,
      });
    }

    let tokenData;
    let usingFallback = false;

    // Routing rules
    if (routing_type === 'invoice' || routing_type === 'estimate' || routing_type === 'system') {
      // Privileged routing types send fully custom content from the org's official
      // billing identity — restrict to roles that legitimately send estimates/invoices.
      const callerRoles = (user.roles || (user.role ? [user.role] : [])).map(r => r.toLowerCase());
      const allowedSystemSenderRoles = ['owner', 'admin', 'estimator', 'accountant', 'shop_manager'];
      if (!callerRoles.some(r => allowedSystemSenderRoles.includes(r))) {
        return Response.json({ error: 'Not authorized to send email from the company billing address.' }, { status: 403 });
      }
      console.log(`[sendGmail] request: to=${to} routing_type=${routing_type} sender=system(org=${user.organization_id})`);
      tokenData = await getValidToken(base44, 'system', null, user.organization_id);
      if (tokenData.error) {
        console.log(`[sendGmail] system sender unavailable: error=${tokenData.error} — no AppSettings record with setting_key="gmail_system_sender" is connected/found`);
        return Response.json({
          error: `Your company email isn't connected yet. Connect it in Settings → Integrations before sending estimates or invoices.`,
          code: 'system_sender_unavailable',
          detail: tokenData.error,
        }, { status: 503 });
      }
      console.log(`[sendGmail] system token resolved OK, sending from=${tokenData.from}`);
    } else if (routing_type === 'user_message') {
      if (sender_employee_id) {
        // Only allow sending as: the caller's own linked employee record, or — for
        // owners/admins — another employee within the caller's own organization.
        const senderEmp = await base44.asServiceRole.entities.Employee.filter({ id: sender_employee_id });
        const targetEmployee = senderEmp[0];
        const callerRoles = (user.roles || (user.role ? [user.role] : [])).map(r => r.toLowerCase());
        const isSelf = targetEmployee && targetEmployee.user_id === user.id;
        const isAdminInSameOrg = targetEmployee && targetEmployee.organization_id === user.organization_id && (callerRoles.includes('owner') || callerRoles.includes('admin'));

        if (!targetEmployee || (!isSelf && !isAdminInSameOrg)) {
          return Response.json({ error: 'Not authorized to send email as this employee.' }, { status: 403 });
        }
        tokenData = await getValidToken(base44, 'user', sender_employee_id, user.organization_id);
      } else {
        tokenData = { error: 'user_not_connected' };
      }
      if (tokenData.error) {
        // Fallback to system sender for user messages
        tokenData = await getValidToken(base44, 'system', null, user.organization_id);
        usingFallback = true;
        if (tokenData.error) {
          return Response.json({
            error: 'Neither user Gmail nor system sender is configured. Cannot send email.',
            code: 'no_sender_available',
          }, { status: 503 });
        }
      }
    } else {
      return Response.json({ error: 'Invalid routing_type.' }, { status: 400 });
    }

    const rawEmail = buildRawEmail({
      from: tokenData.from,
      fromName: orgName,
      to,
      subject,
      htmlBody: html_body,
      textBody: text_body,
    });

    const sendRes = await fetch('https://gmail.googleapis.com/gmail/v1/users/me/messages/send', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${tokenData.token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ raw: rawEmail }),
    });

    const sendData = await sendRes.json();

    if (!sendRes.ok) {
      return Response.json({ error: 'Gmail API error', detail: sendData }, { status: 502 });
    }

    return Response.json({
      ok: true,
      message_id: sendData.id,
      thread_id: sendData.threadId || null,
      from: tokenData.from,
      used_fallback: usingFallback,
      fallback_message: usingFallback
        ? `Sending from ${tokenData.from} — connect your email in Settings to send from your own address.`
        : null,
    });
  } catch (error) {
    return Response.json({ error: error.message }, { status: 500 });
  }
});