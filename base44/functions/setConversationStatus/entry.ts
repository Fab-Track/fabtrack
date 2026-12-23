import { createClientFromRequest } from 'npm:@base44/sdk@0.8.54';

const ALLOWED = new Set(['open', 'archived', 'spam']);

// The only client-reachable way to change Conversation.status (triage: open / archived / spam).
// Verifies the thread belongs to the caller's organization before writing the single field.
export default async function (req) {
  try {
    const base44 = createClientFromRequest(req);
    const user = await base44.auth.me().catch((e) => (e.status === 401 ? null : Promise.reject(e)));
    if (!user) return Response.json({ error: 'Unauthorized' }, { status: 401 });

    const organization_id = user.data?.organization_id || user.organization_id;
    if (!organization_id) return Response.json({ error: 'No organization on this user' }, { status: 403 });

    const body = await req.json().catch(() => ({}));
    const conversationId = body.conversation_id;
    const status = String(body.status || '');
    if (!conversationId) return Response.json({ error: 'conversation_id is required' }, { status: 400 });
    if (!ALLOWED.has(status)) {
      return Response.json({ error: 'status must be open, archived or spam' }, { status: 400 });
    }

    const conversation = await base44.asServiceRole.entities.Conversation.get(conversationId)
      .catch((e) => (e.status === 404 ? null : Promise.reject(e)));
    if (!conversation) return Response.json({ error: 'Conversation not found' }, { status: 404 });
    if (conversation.organization_id !== organization_id) {
      return Response.json({ error: 'Conversation not in your organization' }, { status: 403 });
    }

    await base44.asServiceRole.entities.Conversation.update(conversation.id, { status });

    return Response.json({ ok: true, conversation_id: conversation.id, status });
  } catch (error) {
    return Response.json({ error: error.message }, { status: 500 });
  }
}