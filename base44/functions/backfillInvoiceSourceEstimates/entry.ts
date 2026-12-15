import { createClientFromRequest } from 'npm:@base44/sdk@0.8.54';

// Migration: backfills Invoice.source_estimate_id (and source_change_order_id) from the job.
// _est_line_idx only carries a line position, so the estimate is matched on the job:
// exactly one approved, non-superseded estimate → link it. Zero or several → leave null
// and report the invoice for manual review. Never guesses. Totals and sync fields untouched.

const SUPERSEDED = /superseded/i;
const PAGE = 500;

function isApproved(est) {
  return !!(est.approved_date || est.approved_at);
}

function qualifies(est) {
  return isApproved(est) && !SUPERSEDED.test(est.notes || '');
}

async function loadAll(entity, query) {
  const out = [];
  let cursor = null;
  for (let i = 0; i < 60; i++) {
    const page = await entity.filter(query, cursor ? { limit: PAGE, cursor } : { limit: PAGE });
    out.push(...(page.items || []));
    if (!page.has_more || !page.next_cursor) break;
    cursor = page.next_cursor;
  }
  return out;
}

export default async function (req) {
  try {
    const base44 = createClientFromRequest(req);
    const user = await base44.auth.me().catch((e) => (e.status === 401 ? null : Promise.reject(e)));
    if (!user) return Response.json({ error: 'Unauthorized' }, { status: 401 });

    const role = (user.role || '').toLowerCase();
    if (!['admin', 'owner', 'super_admin'].includes(role)) {
      return Response.json({ error: 'Forbidden — admin or owner access required' }, { status: 403 });
    }

    const body = await req.json().catch(() => ({}));
    const organizationId = body.organization_id || user.data?.organization_id || user.organization_id;
    const dryRun = body.dry_run === true;
    if (!organizationId) return Response.json({ error: 'organization_id is required' }, { status: 400 });

    const svc = base44.asServiceRole.entities;

    const [invoices, estimates, changeOrders] = await Promise.all([
      loadAll(svc.Invoice, { organization_id: organizationId }),
      loadAll(svc.Estimate, { organization_id: organizationId }),
      loadAll(svc.ChangeOrder, { organization_id: organizationId }),
    ]);

    const estimatesByJob = new Map();
    for (const est of estimates) {
      if (!est.job_id) continue;
      if (!estimatesByJob.has(est.job_id)) estimatesByJob.set(est.job_id, []);
      estimatesByJob.get(est.job_id).push(est);
    }
    const changeOrderIds = new Set(changeOrders.map((co) => co.id));

    const summary = {
      organization_id: organizationId,
      dry_run: dryRun,
      scanned: invoices.length,
      linked: 0,
      already_linked: 0,
      left_null: 0,
      no_estimate_on_job: 0,
      no_approved_estimate: 0,
      ambiguous: 0,
      change_order_linked: 0,
      change_order_ambiguous: 0,
      review: [],
      spot_check: [],
      errors: [],
    };

    const estimateUpdates = [];
    const coUpdates = [];

    for (const inv of invoices) {
      try {
        const jobEstimates = estimatesByJob.get(inv.job_id) || [];

        // --- source_estimate_id ---
        if (inv.source_estimate_id) {
          summary.already_linked++;
        } else {
          const candidates = jobEstimates.filter(qualifies);
          if (candidates.length === 1) {
            estimateUpdates.push({ id: inv.id, source_estimate_id: candidates[0].id });
            summary.linked++;
            if (summary.spot_check.length < 5) {
              summary.spot_check.push({
                invoice_number: inv.invoice_number,
                invoice_total: inv.total,
                estimate_number: candidates[0].estimate_number,
                estimate_total: candidates[0].total,
                job_id: inv.job_id,
              });
            }
          } else {
            summary.left_null++;
            if (jobEstimates.length === 0) summary.no_estimate_on_job++;
            else if (candidates.length === 0) summary.no_approved_estimate++;
            else summary.ambiguous++;
            summary.review.push({
              invoice_number: inv.invoice_number,
              invoice_id: inv.id,
              job_id: inv.job_id,
              job_number: inv.job_number,
              reason: jobEstimates.length === 0
                ? 'no estimates on job'
                : candidates.length === 0
                  ? 'no approved, non-superseded estimate'
                  : `ambiguous — ${candidates.length} qualifying estimates`,
              candidate_estimates: candidates.map((e) => e.estimate_number),
            });
          }
        }

        // --- source_change_order_id (via _co_id on line items) ---
        if (!inv.source_change_order_id) {
          const coIds = [...new Set((inv.line_items || []).map((li) => li && li._co_id).filter(Boolean))];
          if (coIds.length > 0) {
            const known = coIds.filter((id) => changeOrderIds.has(id));
            if (known.length === 1 && coIds.length === 1) {
              coUpdates.push({ id: inv.id, source_change_order_id: known[0] });
              summary.change_order_linked++;
            } else {
              summary.change_order_ambiguous++;
              summary.review.push({
                invoice_number: inv.invoice_number,
                invoice_id: inv.id,
                job_id: inv.job_id,
                job_number: inv.job_number,
                reason: `change order ambiguous — _co_id values: ${coIds.join(', ') || 'none match a ChangeOrder record'}`,
              });
            }
          }
        }
      } catch (err) {
        summary.errors.push({ invoice_id: inv.id, error: err.message });
      }
    }

    if (!dryRun) {
      for (const batch of [estimateUpdates, coUpdates]) {
        for (let i = 0; i < batch.length; i += 200) {
          const chunk = batch.slice(i, i + 200);
          if (chunk.length) await svc.Invoice.bulkUpdate(chunk);
        }
      }
    }

    console.log('backfillInvoiceSourceEstimates', JSON.stringify({
      dry_run: dryRun,
      scanned: summary.scanned,
      linked: summary.linked,
      left_null: summary.left_null,
      ambiguous: summary.ambiguous,
      change_order_linked: summary.change_order_linked,
      errors: summary.errors.length,
    }));

    return Response.json(summary);
  } catch (error) {
    return Response.json({ error: error.message }, { status: 500 });
  }
}