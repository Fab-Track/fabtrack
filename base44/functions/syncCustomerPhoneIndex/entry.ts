import { createClientFromRequest } from 'npm:@base44/sdk@0.8.54';
import { rebuildPhoneIndex } from '../../shared/phoneIndex.ts';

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

    // Clean rebuild: drop every index row for this customer, then recreate from current data.
    const result = await rebuildPhoneIndex(base44, customerId);
    if (result.error === 'not_found') return Response.json({ error: 'Customer not found' }, { status: 404 });
    if (result.error === 'no_org') return Response.json({ error: 'Customer has no organization_id' }, { status: 400 });

    return Response.json({ success: true, customer_id: customerId, indexed: result.indexed });
  } catch (error) {
    return Response.json({ error: error.message }, { status: 500 });
  }
}