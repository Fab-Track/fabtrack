// linkUnknownThread — attach a phone-number thread (messages + calls from a number with no
// customer on file) to a Customer, either by creating one or by linking an existing record.
// Every CommMessage / CallLog / Conversation from that number is repointed at the customer so
// the thread shows under their name in Conversations, and the phone index is rebuilt so the
// next inbound text or call threads automatically.
//
// Requires a signed-in org user; all writes are scoped to their organization_id.

import { createClientFromRequest } from 'npm:@base44/sdk@0.8.54';
import { normalizeE164, rowsOf } from '../../shared/telnyx.ts';
import { rebuildPhoneIndex } from '../../shared/phoneIndex.ts';
import { resolveConversation, mergeConversations } from '../../shared/conversations.ts';

export default async function (req) {
  try {
    const base44 = createClientFromRequest(req);

    const user = await base44.auth.me().catch((e) => (e.status === 401 ? null : Promise.reject(e)));
    if (!user) return Response.json({ error: 'Unauthorized' }, { status: 401 });

    const organization_id = user.organization_id;
    if (!organization_id) return Response.json({ error: 'No organization on this user' }, { status: 400 });

    const body = await req.json().catch(() => ({}));
    const phone = normalizeE164(body.phone);
    const email = String(body.email || '').trim().toLowerCase();
    if (!phone && !email) {
      return Response.json({ error: 'A phone number or email address is required' }, { status: 400 });
    }

    let customer = null;

    if (body.customer_id) {
      customer = await base44.asServiceRole.entities.Customer.get(body.customer_id)
        .catch((e) => (e.status === 404 ? null : Promise.reject(e)));
      if (!customer || customer.organization_id !== organization_id) {
        return Response.json({ error: 'Customer not found' }, { status: 404 });
      }
      await ensureCustomerHasContact(base44, customer, phone, email);
      customer = await base44.asServiceRole.entities.Customer.get(customer.id);
    } else {
      const first = String(body.first_name || '').trim();
      const last = String(body.last_name || '').trim();
      const typed = [first, last].filter(Boolean).join(' ');
      const name = typed || String(body.name || '').trim() || displayPhone(phone) || email;
      customer = await base44.asServiceRole.entities.Customer.create({
        organization_id,
        name,
        ...(first ? { first_name: first } : {}),
        ...(last ? { last_name: last } : {}),
        ...(email ? { email } : {}),
        ...(phone ? { phone, phone_e164: phone } : {}),
      });
    }

    // Canonical thread: resolve the customer's Conversation, then fold every thread keyed to
    // this number/email into it, so converting a contact never leaves a duplicate behind.
    let target = await resolveConversation(base44, {
      organization_id,
      customer_id: customer.id,
      phone,
      email,
      contact_name: customer.name,
    });

    const orphanRows = rowsOf(await base44.asServiceRole.entities.Conversation.filter(
      phone
        ? { organization_id, $or: [{ contact_identity: phone }, { contact_phone_e164: phone }] }
        : { organization_id, contact_identity: email },
      { limit: 50 },
    )).filter((c) => c.id !== target.id);

    for (const orphan of orphanRows) {
      target = await mergeConversations(base44, { source: orphan, target });
    }

    // Repoint the remaining history at the customer and its thread — by number when there is
    // one, by email address for email-only threads.
    const msgRows = rowsOf(await base44.asServiceRole.entities.CommMessage.filter(
      phone
        ? { organization_id, customer_id: null, $or: [{ from_phone: phone }, { to_phone: phone }] }
        : { organization_id, customer_id: null, $or: [{ from_email: email }, { to_email: email }] },
      { limit: 500 },
    ));
    if (msgRows.length) {
      await base44.asServiceRole.entities.CommMessage.bulkUpdate(
        msgRows.map((m) => ({
          id: m.id,
          customer_id: customer.id,
          customer_name: customer.name,
          conversation_id: target.id,
        })),
      );
    }

    const callRows = phone
      ? rowsOf(await base44.asServiceRole.entities.CallLog.filter({
        organization_id,
        customer_id: null,
        $or: [{ from_e164: phone }, { to_e164: phone }],
      }, { limit: 500 }))
      : [];
    if (callRows.length) {
      await base44.asServiceRole.entities.CallLog.bulkUpdate(
        callRows.map((c) => ({ id: c.id, customer_id: customer.id, conversation_id: target.id })),
      );
    }

    // Guarantee the number resolves to this customer on the next inbound text or call.
    if (phone) await rebuildPhoneIndex(base44, customer.id);

    return Response.json({
      ok: true,
      customer,
      conversation_id: target.id,
      messages: msgRows.length,
      calls: callRows.length,
      conversations: orphanRows.length,
    });
  } catch (error) {
    return Response.json({ error: error.message }, { status: 500 });
  }
}

// A linked customer may not carry this number yet — add it as a contact (or as their primary
// phone when they have none) so future traffic from it threads under their name. Email-only
// threads fill in the customer's email address when they have none on file.
async function ensureCustomerHasContact(base44, customer, phone, email) {
  if (email && !String(customer.email || '').trim()) {
    await base44.asServiceRole.entities.Customer.update(customer.id, { email });
  }

  if (!phone) return;

  const contacts = Array.isArray(customer.contacts) ? customer.contacts : [];
  const same = (value) => normalizeE164(value) === phone;
  if (same(customer.phone) || same(customer.phone_e164) || contacts.some((c) => same(c.phone) || same(c.phone_e164))) {
    return;
  }

  const contact = {
    id: crypto.randomUUID(),
    name: customer.name || displayPhone(phone),
    phone,
    phone_e164: phone,
    is_primary: !customer.phone,
    created_at: new Date().toISOString(),
  };

  await base44.asServiceRole.entities.Customer.update(customer.id, {
    contacts: [...contacts, contact],
    ...(customer.phone ? {} : { phone, phone_e164: phone }),
  });
}

// (801) 210-9103 style, used when a new customer is named after its number.
function displayPhone(e164) {
  const d = String(e164 || '').replace(/\D/g, '');
  if (d.length === 11 && d.startsWith('1')) return `(${d.slice(1, 4)}) ${d.slice(4, 7)}-${d.slice(7)}`;
  if (d.length === 10) return `(${d.slice(0, 3)}) ${d.slice(3, 6)}-${d.slice(6)}`;
  return e164 || 'Unknown number';
}