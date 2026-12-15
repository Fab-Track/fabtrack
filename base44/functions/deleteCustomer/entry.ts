import { createClientFromRequest } from 'npm:@base44/sdk@0.8.54';

// Deletes one customer for the signed-in user's organization.
// Runs server-side because the cleanup needs the service role:
//   - ContactPhoneIndex rows are write-protected from users (only the sync function may write them)
//   - the customer's conversation/call history must be unlinked so it stays visible as a
//     phone-number thread instead of pointing at a record that no longer exists
// A customer that still has jobs is refused: every job must keep a real customer record.
export default async function (req) {
  try {
    const base44 = createClientFromRequest(req);

    const user = await base44.auth.me().catch((e) => (e.status === 401 ? null : Promise.reject(e)));
    if (!user) return Response.json({ error: 'Unauthorized' }, { status: 401 });
    if (user.role !== 'admin' && user.role !== 'owner') {
      return Response.json({ error: 'Only an owner or admin can delete a customer.' }, { status: 403 });
    }

    const body = await req.json().catch(() => ({}));
    const customerId = body.customer_id;
    if (!customerId) return Response.json({ error: 'customer_id is required' }, { status: 400 });

    const customer = await base44.asServiceRole.entities.Customer.get(customerId)
      .catch((e) => (e.status === 404 ? null : Promise.reject(e)));
    if (!customer || customer.organization_id !== user.organization_id) {
      return Response.json({ error: 'Customer not found' }, { status: 404 });
    }

    // Jobs must never be left pointing at a customer that no longer exists.
    const orgId = customer.organization_id;
    const byId = await base44.asServiceRole.entities.Job.count({
      organization_id: orgId, customer_id: customerId,
    }).catch(() => 0);
    const byName = customer.name
      ? await base44.asServiceRole.entities.Job.count({
          organization_id: orgId, customer_name: customer.name,
        }).catch(() => 0)
      : 0;
    const jobCount = Math.max(byId || 0, byName || 0);
    if (jobCount > 0) {
      return Response.json({
        error: `This customer has ${jobCount} job${jobCount === 1 ? '' : 's'}. Delete or reassign those jobs before removing the customer.`,
        job_count: jobCount,
      }, { status: 409 });
    }

    // Phone index rows exist only for live customers.
    await base44.asServiceRole.entities.ContactPhoneIndex.deleteMany({
      organization_id: orgId, customer_id: customerId,
    });

    // Keep the history: unlink it so the thread reads as a phone number instead of a dead record.
    await base44.asServiceRole.entities.Conversation.updateMany(
      { organization_id: orgId, customer_id: customerId },
      { $set: { customer_id: null } },
    ).catch(() => {});
    await base44.asServiceRole.entities.CallLog.updateMany(
      { organization_id: orgId, customer_id: customerId },
      { $set: { customer_id: null } },
    ).catch(() => {});
    await base44.asServiceRole.entities.CommMessage.updateMany(
      { organization_id: orgId, customer_id: customerId },
      { $set: { customer_id: null } },
    ).catch(() => {});

    await base44.asServiceRole.entities.Customer.delete(customerId);

    return Response.json({ success: true, customer_id: customerId, customer_name: customer.name || null });
  } catch (error) {
    return Response.json({ error: error.message }, { status: 500 });
  }
}