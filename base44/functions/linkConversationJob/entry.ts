import { createClientFromRequest } from 'npm:@base44/sdk@0.8.54';
import { rowsOf } from '../../shared/conversations.ts';

// Manual job link for a conversation thread.
// Body: { conversation_id, job_id } — job_id null clears the link.
//
// The Conversation entity denies client writes, so this guarded endpoint is the ONLY
// client-reachable way to set a thread's job. It verifies the caller's organization on both
// the conversation and the job, then stamps the job on the thread's messages and calls so
// every item in the thread carries the same job.
export default async function (req) {
  try {
    const base44 = createClientFromRequest(req);
    const user = await base44.auth.me().catch((e) => (e.status === 401 ? null : Promise.reject(e)));
    if (!user?.organization_id) {
      return Response.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const body = await req.json().catch(() => ({}));
    const conversation_id = body.conversation_id;
    if (!conversation_id) {
      return Response.json({ error: 'conversation_id required' }, { status: 400 });
    }

    const conversation = await base44.asServiceRole.entities.Conversation.get(conversation_id)
      .catch((e) => (e.status === 404 ? null : Promise.reject(e)));
    if (!conversation || conversation.organization_id !== user.organization_id) {
      return Response.json({ error: 'Conversation not in your organization' }, { status: 403 });
    }

    let fields = { job_id: null, job_number: null, job_name: null };

    if (body.job_id) {
      const job = await base44.asServiceRole.entities.Job.get(body.job_id)
        .catch((e) => (e.status === 404 ? null : Promise.reject(e)));
      if (!job || job.organization_id !== user.organization_id) {
        return Response.json({ error: 'Job not in your organization' }, { status: 403 });
      }
      // A thread is linked to its own customer's jobs, never another customer's.
      if (conversation.customer_id && job.customer_id && job.customer_id !== conversation.customer_id) {
        return Response.json({ error: 'That job belongs to a different customer' }, { status: 400 });
      }
      fields = {
        job_id: job.id,
        job_number: job.job_number || null,
        job_name: job.job_name || null,
      };
    }

    await base44.asServiceRole.entities.Conversation.update(conversation_id, fields);

    // Stamp every message and call on the thread so the job shows on each item.
    let updated_items = 0;
    for (const entity of ['CommMessage', 'CallLog']) {
      let cursor = null;
      let guard = 0;
      while (guard++ < 20) {
        const page = await base44.asServiceRole.entities[entity].filter(
          { organization_id: user.organization_id, conversation_id },
          { limit: 200, ...(cursor ? { cursor } : {}) },
        );
        const items = rowsOf(page);
        if (items.length) {
          await base44.asServiceRole.entities[entity].bulkUpdate(
            items.map((row) => ({ id: row.id, ...fields })),
          );
          updated_items += items.length;
        }
        if (Array.isArray(page) || !page.has_more) break;
        cursor = page.next_cursor;
      }
    }

    return Response.json({ ok: true, conversation_id, ...fields, updated_items }, { status: 200 });
  } catch (error) {
    return Response.json({ error: error.message }, { status: 500 });
  }
}