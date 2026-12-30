import { createClientFromRequest } from 'npm:@base44/sdk@0.8.54';
import { nextJobNumber, ensureJobNumberUnique } from '../../shared/jobNumber.js';

export default async function (req) {
  try {
    const base44 = createClientFromRequest(req);
    const user = await base44.auth.me().catch((e) => (e.status === 401 ? null : Promise.reject(e)));
    if (!user) return Response.json({ error: 'Unauthorized' }, { status: 401 });

    const orgId = user.organization_id || user.data?.organization_id;
    if (!orgId) return Response.json({ error: 'No organization on this account' }, { status: 400 });

    const body = await req.json().catch(() => ({}));
    const desired = typeof body.desired_number === 'string' ? body.desired_number : '';
    const jobId = typeof body.job_id === 'string' ? body.job_id : '';

    // Verify (and repair) the number on a job that was just created
    if (jobId) {
      const job = await base44.entities.Job.get(jobId).catch((e) => (e.status === 404 ? null : Promise.reject(e)));
      if (!job || job.organization_id !== orgId) {
        return Response.json({ error: 'Job not found' }, { status: 404 });
      }
      const number = await ensureJobNumberUnique(base44, { orgId, job });
      return Response.json({ number, verified: true });
    }

    // Suggest the next free number, or validate a typed one
    const result = await nextJobNumber(base44, { orgId, desired });
    return Response.json(result);
  } catch (error) {
    if (error.status === 429) {
      const { headers } = error.originalError?.response ?? error.response ?? error;
      return Response.json({ error: error.message }, { status: 429, headers: { 'Retry-After': headers?.get?.('retry-after') ?? '60' } });
    }
    return Response.json({ error: error.message }, { status: 500 });
  }
}