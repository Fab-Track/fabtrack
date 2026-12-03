import { createClientFromRequest } from 'npm:@base44/sdk@0.8.54';
import { normalizePhone, rebuildPhoneIndex } from '../../shared/phoneIndex.ts';

const PAGE_SIZE = 500;
// Index rebuilds are the rate-limited bulk write, so they are paced.
const REBUILD_SPACING_MS = 550;
const MAX_RATE_LIMIT_RETRIES = 3;

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function rateLimitWaitMs(message) {
  const match = /Retry after (\d+)s/i.exec(message || '');
  return match ? (Number(match[1]) + 2) * 1000 : 60000;
}

async function rebuildPaced(base44, customerId) {
  for (let attempt = 0; ; attempt += 1) {
    try {
      return await rebuildPhoneIndex(base44, customerId);
    } catch (error) {
      const isRateLimit = /rate limit/i.test(error.message || '');
      if (!isRateLimit || attempt >= MAX_RATE_LIMIT_RETRIES) throw error;
      await sleep(rateLimitWaitMs(error.message));
    }
  }
}

export default async function (req) {
  try {
    const base44 = createClientFromRequest(req);

    const user = await base44.auth.me().catch((e) => (e.status === 401 ? null : Promise.reject(e)));
    if (!user) return Response.json({ error: 'Unauthorized' }, { status: 401 });
    if (user.role !== 'admin' && user.role !== 'owner') {
      return Response.json({ error: 'Forbidden' }, { status: 403 });
    }

    const body = await req.json().catch(() => ({}));
    const organizationId = body.organization_id || null;
    const query = organizationId ? { organization_id: organizationId } : {};

    const summary = {
      organization_id: organizationId,
      customers_scanned: 0,
      customers_updated: 0,
      contacts_updated: 0,
      index_rows_written: 0,
      unnormalized: [],
    };

    const processCustomer = async (customer) => {
      summary.customers_scanned += 1;

      const patch = {};
      const flag = (field, value, reason, contact) => {
        summary.unnormalized.push({
          customer_id: customer.id,
          customer_name: customer.name || null,
          field,
          contact_name: contact ? contact.name || null : null,
          value,
          reason,
        });
      };

      // Primary phone — populate phone_e164 only; never touch `phone`.
      if (!String(customer.phone_e164 || '').trim() && customer.phone) {
        const { value, reason } = normalizePhone(customer.phone);
        if (value) patch.phone_e164 = value;
        else if (reason) flag('phone', customer.phone, reason, null);
      }

      // Contacts — same rule per contact object.
      const contacts = Array.isArray(customer.contacts) ? customer.contacts : [];
      let contactsChanged = 0;
      const nextContacts = contacts.map((contact) => {
        if (!contact) return contact;
        if (String(contact.phone_e164 || '').trim() || !contact.phone) return contact;
        const { value, reason } = normalizePhone(contact.phone);
        if (value) {
          contactsChanged += 1;
          return { ...contact, phone_e164: value };
        }
        if (reason) flag('contacts[].phone', contact.phone, reason, contact);
        return contact;
      });

      if (contactsChanged > 0) patch.contacts = nextContacts;

      // Only update when something actually changed.
      if (Object.keys(patch).length === 0) return;

      await base44.asServiceRole.entities.Customer.update(customer.id, patch);
      summary.customers_updated += 1;
      summary.contacts_updated += contactsChanged;

      // Repopulate the lookup index in the same pass.
      await sleep(REBUILD_SPACING_MS);
      const indexResult = await rebuildPaced(base44, customer.id);
      if (typeof indexResult.indexed === 'number') {
        summary.index_rows_written += indexResult.indexed;
      }
    };

    // Explicit pagination across every customer.
    let cursor = null;
    do {
      const options = cursor ? { limit: PAGE_SIZE, cursor } : { limit: PAGE_SIZE };
      const page = await base44.asServiceRole.entities.Customer.filter(query, options);
      const items = page.items || [];

      for (const customer of items) {
        await processCustomer(customer);
      }

      cursor = page.has_more ? page.next_cursor : null;
    } while (cursor);

    return Response.json({ success: true, ...summary });
  } catch (error) {
    return Response.json({ error: error.message }, { status: 500 });
  }
}