import { createClientFromRequest } from 'npm:@base44/sdk@0.8.54';

export default async function (req) {
  try {
    const base44 = createClientFromRequest(req);

    const user = await base44.auth.me().catch((e) => (e.status === 401 ? null : Promise.reject(e)));
    if (!user) return Response.json({ error: 'Unauthorized' }, { status: 401 });
    if (user.role !== 'admin' && user.role !== 'owner') {
      return Response.json({ error: 'Forbidden' }, { status: 403 });
    }

    const body = await req.json().catch(() => ({}));
    const customerId = body.customer_id;
    if (!customerId) return Response.json({ error: 'customer_id is required' }, { status: 400 });

    const customer = await base44.asServiceRole.entities.Customer.get(customerId)
      .catch((e) => (e.status === 404 ? null : Promise.reject(e)));
    if (!customer) return Response.json({ error: 'Customer not found' }, { status: 404 });

    const orgId = customer.organization_id;
    if (!orgId) return Response.json({ error: 'Customer has no organization_id' }, { status: 400 });

    // Clean rebuild: drop every index row for this customer, then recreate from current data.
    await base44.asServiceRole.entities.ContactPhoneIndex.deleteMany({
      customer_id: customerId,
      organization_id: orgId,
    });

    const rows = [];
    const seen = new Set();

    const addRow = (phoneE164, kind, contactId, contactName) => {
      const phone = typeof phoneE164 === 'string' ? phoneE164.trim() : '';
      if (!phone) return;
      const key = `${phone}|${contactId ?? ''}`;
      if (seen.has(key)) return;
      seen.add(key);
      rows.push({
        organization_id: orgId,
        customer_id: customerId,
        customer_name: customer.name || null,
        phone_e164: phone,
        contact_id: contactId ?? null,
        contact_name: contactName || null,
        kind,
      });
    };

    addRow(customer.phone_e164, 'primary', null, null);

    (customer.contacts || []).forEach((contact) => {
      if (!contact) return;
      addRow(contact.phone_e164, 'contact', contact.id || null, contact.name || null);
    });

    if (rows.length > 0) {
      await base44.asServiceRole.entities.ContactPhoneIndex.bulkCreate(rows);
    }

    return Response.json({ success: true, customer_id: customerId, indexed: rows.length });
  } catch (error) {
    return Response.json({ error: error.message }, { status: 500 });
  }
}