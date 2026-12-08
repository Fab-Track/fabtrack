import { createClientFromRequest } from 'npm:@base44/sdk@0.8.54';
import { normalizePhone } from '../../shared/phoneIndex.ts';

const CUSTOMER_PAGE_SIZE = 500;
const INDEX_PAGE_SIZE = 500;
const BULK_CHUNK = 200;
const WRITE_SPACING_MS = 600;
const MAX_RATE_LIMIT_RETRIES = 3;

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function rateLimitWaitMs(message) {
  const match = /Retry after (\d+)s/i.exec(message || '');
  return match ? (Number(match[1]) + 2) * 1000 : 60000;
}

async function pacedWrite(base44, rows) {
  for (let attempt = 0; ; attempt += 1) {
    try {
      await base44.asServiceRole.entities.ContactPhoneIndex.bulkCreate(rows);
      return;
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

    // ---- Step 1: clear every existing index row (paged, explicit limit) ----
    let rowsCleared = 0;
    for (;;) {
      const page = await base44.asServiceRole.entities.ContactPhoneIndex.filter(query, { limit: INDEX_PAGE_SIZE });
      const ids = (page.items || []).map((row) => row.id);
      if (ids.length === 0) break;
      await base44.asServiceRole.entities.ContactPhoneIndex.deleteMany({ id: { $in: ids } });
      rowsCleared += ids.length;
      await sleep(WRITE_SPACING_MS);
    }

    // ---- Step 2: rebuild straight from Customer data (read-only on Customer) ----
    let customersScanned = 0;
    let indexRowsWritten = 0;
    const customerIds = new Set();
    const seenPerCustomer = new Map();
    let buffer = [];

    const flush = async () => {
      while (buffer.length > 0) {
        const chunk = buffer.splice(0, BULK_CHUNK);
        await pacedWrite(base44, chunk);
        indexRowsWritten += chunk.length;
        await sleep(WRITE_SPACING_MS);
      }
    };

    // Defensive: normalize `phone` on the fly when `phone_e164` is missing.
    const e164Of = (phoneE164, phone) => {
      const direct = typeof phoneE164 === 'string' ? phoneE164.trim() : '';
      if (direct) return direct;
      return normalizePhone(phone).value;
    };

    const addRow = (customer, phoneE164, kind, contactId, contactName) => {
      const phone = typeof phoneE164 === 'string' ? phoneE164.trim() : '';
      if (!phone) return;
      const seenKey = `${customer.id}|${phone}|${contactId || ''}`;
      if (seenPerCustomer.has(seenKey)) return;
      seenPerCustomer.set(seenKey, true);
      customerIds.add(customer.id);
      buffer.push({
        organization_id: customer.organization_id,
        customer_id: customer.id,
        customer_name: customer.name || null,
        phone_e164: phone,
        contact_id: contactId || null,
        contact_name: contactName || null,
        kind,
      });
    };

    let cursor = null;
    do {
      const options = cursor ? { limit: CUSTOMER_PAGE_SIZE, cursor } : { limit: CUSTOMER_PAGE_SIZE };
      const page = await base44.asServiceRole.entities.Customer.filter(query, options);
      const customers = page.items || [];

      for (const customer of customers) {
        customersScanned += 1;
        if (!customer.organization_id) continue;

        addRow(customer, e164Of(customer.phone_e164, customer.phone), 'primary', null, null);

        const contacts = Array.isArray(customer.contacts) ? customer.contacts : [];
        contacts.forEach((contact) => {
          if (!contact) return;
          addRow(customer, e164Of(contact.phone_e164, contact.phone), 'contact', contact.id, contact.name);
        });
      }

      if (buffer.length >= BULK_CHUNK) await flush();

      cursor = page.has_more ? page.next_cursor : null;
    } while (cursor);

    await flush();

    // ---- Verify: no index row landed with a blank phone ----
    let blankPhoneRows = 0;
    let verifyCursor = null;
    do {
      const options = verifyCursor ? { limit: INDEX_PAGE_SIZE, cursor: verifyCursor } : { limit: INDEX_PAGE_SIZE };
      const page = await base44.asServiceRole.entities.ContactPhoneIndex.filter(query, options);
      (page.items || []).forEach((row) => {
        if (!String(row.phone_e164 || '').trim()) blankPhoneRows += 1;
      });
      verifyCursor = page.has_more ? page.next_cursor : null;
    } while (verifyCursor);

    return Response.json({
      success: true,
      organization_id: organizationId,
      customers_scanned: customersScanned,
      index_rows_written: indexRowsWritten,
      distinct_customer_ids: customerIds.size,
      blank_phone_rows: blankPhoneRows,
      rows_cleared: rowsCleared,
    });
  } catch (error) {
    return Response.json({ error: error.message }, { status: 500 });
  }
}