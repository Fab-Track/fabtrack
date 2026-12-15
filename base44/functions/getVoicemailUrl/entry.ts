// getVoicemailUrl — hands the app a playable link for one call's recording.
// Telnyx download URLs are pre-signed and expire after 10 minutes, so a stored URL can never be
// played later: this resolves a fresh one each time the user presses Play.
import { createClientFromRequest } from 'npm:@base44/sdk@0.8.54';
import { recordingDownloadUrl } from '../../shared/telnyx.ts';

export default async function (req) {
  try {
    const base44 = createClientFromRequest(req);
    const user = await base44.auth.me().catch((e) => (e.status === 401 ? null : Promise.reject(e)));
    if (!user) return Response.json({ error: 'Unauthorized' }, { status: 401 });

    const { call_log_id } = await req.json().catch(() => ({}));
    if (!call_log_id) return Response.json({ error: 'call_log_id is required' }, { status: 400 });

    // User-scoped read: RLS keeps this to the caller's own organization.
    const log = await base44.entities.CallLog.get(call_log_id)
      .catch((e) => (e.status === 404 ? null : Promise.reject(e)));
    if (!log) return Response.json({ error: 'Call not found' }, { status: 404 });

    const resolved = await recordingDownloadUrl({ sessionId: log.call_session_id });
    if (!resolved?.url) return Response.json({ error: 'No recording for this call' }, { status: 404 });

    // Backfill the row so the list shows its Play control and the message length.
    const patch = { recording_url: resolved.url, voicemail_url: resolved.url };
    if (resolved.durationSeconds > 0) patch.duration_seconds = resolved.durationSeconds;
    await base44.asServiceRole.entities.CallLog.update(log.id, patch);

    return Response.json({ url: resolved.url, duration_seconds: resolved.durationSeconds || null });
  } catch (error) {
    return Response.json({ error: error.message }, { status: 500 });
  }
}