import { createClientFromRequest } from 'npm:@base44/sdk@0.8.54';
import { recomputeInvoicePaid } from '../../shared/payments.js';

// Shop-floor roles cannot record money. Payment writes are backend-only (entity RLS denies all
// app-user writes), so this allow-list is the gate for every payment write in the app.
const ALLOWED_ROLES = ['owner', 'admin', 'manager', 'shop_manager', 'estimator', 'accountant', 'payroll', 'super_admin'];

function rolesOf(user) {
  const list = Array.isArray(user?.roles) && user.roles.length > 0
    ? user.roles
    : (user?.role ? [user.role] : []);
  return list.map((r) => String(r).toLowerCase());
}

function clean(value) {
  return typeof value === 'string' && value.trim() ? value.trim() : null;
}

export default async function (req) {
  try {
    const base44 = createClientFromRequest(req);
    const user = await base44.auth.me().catch((e) => (e.status === 401 ? null : Promise.reject(e)));
    if (!user) return Response.json({ error: 'Unauthorized' }, { status: 401 });

    const roles = rolesOf(user);
    if (!roles.some((r) => ALLOWED_ROLES.includes(r))) {
      return Response.json({ error: 'You do not have permission to record payments.' }, { status: 403 });
    }

    const body = await req.json().catch(() => ({}));
    const action = body?.action || 'create';
    const orgId = user.organization_id || user.data?.organization_id;
    if (!orgId) return Response.json({ error: 'No organization on this account.' }, { status: 403 });

    // ── Create ──────────────────────────────────────────────────────
    if (action === 'create') {
      const invoiceId = body?.invoice_id;
      if (!invoiceId) return Response.json({ error: 'invoice_id is required' }, { status: 400 });

      const amount = Number(body?.amount);
      if (!(amount > 0)) return Response.json({ error: 'Enter an amount greater than zero.' }, { status: 400 });

      const invoice = await base44.asServiceRole.entities.Invoice.get(invoiceId)
        .catch((e) => (e.status === 404 ? null : Promise.reject(e)));
      if (!invoice) return Response.json({ error: 'Invoice not found' }, { status: 404 });
      if (invoice.organization_id !== orgId) return Response.json({ error: 'Forbidden' }, { status: 403 });

      const existing = await base44.asServiceRole.entities.Payment.filter(
        { invoice_id: invoiceId },
        { limit: 500 }
      );
      const rows = existing.items || [];

      // First payment on an invoice that was marked paid by hand: keep that money by turning it
      // into a real payment row, so the sum of payments never drops below what was already paid.
      if (rows.length === 0 && Number(invoice.amount_paid) > 0) {
        await base44.asServiceRole.entities.Payment.create({
          organization_id: invoice.organization_id,
          invoice_id: invoiceId,
          job_id: invoice.job_id || null,
          customer_id: invoice.customer_id || null,
          amount: Number(Number(invoice.amount_paid).toFixed(2)),
          payment_method: invoice.payment_method || 'Other',
          payment_date: invoice.paid_date || invoice.issued_date || new Date().toISOString().split('T')[0],
          reference_number: 'Existing balance carried forward',
          qbo_sync_status: 'not_synced',
        });
      }

      const payment = await base44.asServiceRole.entities.Payment.create({
        organization_id: invoice.organization_id,
        invoice_id: invoiceId,
        job_id: invoice.job_id || null,
        customer_id: invoice.customer_id || null,
        amount: Number(amount.toFixed(2)),
        payment_method: clean(body?.payment_method),
        payment_date: clean(body?.payment_date),
        reference_number: clean(body?.reference_number),
        qbo_sync_status: 'not_synced',
      });

      const totals = await recomputeInvoicePaid(base44, invoiceId);
      return Response.json({ ok: true, payment, totals });
    }

    // ── Update / delete ─────────────────────────────────────────────
    if (action === 'update' || action === 'delete') {
      const paymentId = body?.payment_id;
      if (!paymentId) return Response.json({ error: 'payment_id is required' }, { status: 400 });

      const payment = await base44.asServiceRole.entities.Payment.get(paymentId)
        .catch((e) => (e.status === 404 ? null : Promise.reject(e)));
      if (!payment) return Response.json({ error: 'Payment not found' }, { status: 404 });
      if (payment.organization_id !== orgId) return Response.json({ error: 'Forbidden' }, { status: 403 });

      if (action === 'update') {
        const patch = {};
        if (body.amount !== undefined) {
          const amount = Number(body.amount);
          if (!(amount > 0)) return Response.json({ error: 'Enter an amount greater than zero.' }, { status: 400 });
          patch.amount = Number(amount.toFixed(2));
        }
        if (body.payment_method !== undefined) patch.payment_method = clean(body.payment_method);
        if (body.payment_date !== undefined) patch.payment_date = clean(body.payment_date);
        if (body.reference_number !== undefined) patch.reference_number = clean(body.reference_number);
        if (Object.keys(patch).length) {
          await base44.asServiceRole.entities.Payment.update(paymentId, patch);
        }
      } else {
        await base44.asServiceRole.entities.Payment.delete(paymentId);
      }

      const totals = await recomputeInvoicePaid(base44, payment.invoice_id);
      return Response.json({ ok: true, totals });
    }

    return Response.json({ error: `Unknown action: ${action}` }, { status: 400 });
  } catch (error) {
    const detail = error?.response?.data?.error || error?.response?.data?.message || null;
    return Response.json({ error: error.message, detail }, { status: 500 });
  }
}