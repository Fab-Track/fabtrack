// Shared phone helpers: E.164 normalization and ContactPhoneIndex rebuild.

/**
 * Normalize a US/Canada-default phone to E.164.
 * Returns { value, reason }: value is the normalized number, or null when it
 * could not be normalized (reason explains why) or when the input is empty
 * (reason null — nothing to report).
 */
export function normalizePhone(raw) {
  if (typeof raw !== 'string') return { value: null, reason: 'not a string' };
  const trimmed = raw.trim();
  if (!trimmed) return { value: null, reason: null };

  // Extensions and trailing junk make the digits ambiguous: flag, don't guess.
  if (/\b(?:ext|extension|x)\.?\s*\d/i.test(trimmed)) {
    return { value: null, reason: 'extension or trailing digits' };
  }

  const digits = trimmed.replace(/\D/g, '');
  if (!digits) return { value: null, reason: 'no digits' };
  if (digits.length === 10) return { value: '+1' + digits, reason: null };
  if (digits.length === 11 && digits.startsWith('1')) return { value: '+' + digits, reason: null };
  if (digits.length < 10 || digits.length > 15) {
    return { value: null, reason: `${digits.length} digits` };
  }
  return { value: '+' + digits, reason: null };
}

/**
 * Clean rebuild of one customer's ContactPhoneIndex rows.
 * Returns { indexed } on success, or { error: 'not_found' | 'no_org' }.
 */
export async function rebuildPhoneIndex(base44, customerId) {
  const customer = await base44.asServiceRole.entities.Customer.get(customerId)
    .catch((e) => (e.status === 404 ? null : Promise.reject(e)));
  if (!customer) return { error: 'not_found' };

  const orgId = customer.organization_id;
  if (!orgId) return { error: 'no_org' };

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

  // Defensive: fall back to normalizing `phone` when `phone_e164` is missing, so a
  // number is never dropped from the index because the UI didn't normalize it.
  const e164Of = (phoneE164, phone) => {
    const direct = typeof phoneE164 === 'string' ? phoneE164.trim() : '';
    if (direct) return direct;
    return normalizePhone(phone).value;
  };

  addRow(e164Of(customer.phone_e164, customer.phone), 'primary', null, null);

  (customer.contacts || []).forEach((contact) => {
    if (!contact) return;
    addRow(e164Of(contact.phone_e164, contact.phone), 'contact', contact.id || null, contact.name || null);
  });

  if (rows.length > 0) {
    await base44.asServiceRole.entities.ContactPhoneIndex.bulkCreate(rows);
  }

  // Self-heal: drop duplicate rows left behind by a concurrent rebuild.
  const existing = await base44.asServiceRole.entities.ContactPhoneIndex.filter(
    { customer_id: customerId, organization_id: orgId },
    { limit: 500 },
  );
  const seenKeys = new Set();
  const extraIds = [];
  (existing.items || []).forEach((row) => {
    const key = `${row.phone_e164}|${row.contact_id ?? ''}`;
    if (seenKeys.has(key)) extraIds.push(row.id);
    else seenKeys.add(key);
  });
  if (extraIds.length > 0) {
    await base44.asServiceRole.entities.ContactPhoneIndex.deleteMany({ id: { $in: extraIds } });
  }

  return { indexed: rows.length };
}