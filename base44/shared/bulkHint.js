// Bulk-mail triage signal for inbound email.
//
// A List-Unsubscribe header or a no-reply / marketing sender is a clear bulk signal. This is a
// HINT only: it tags the thread for faster triage and never hides or auto-spams anything, because
// a real lead can arrive through a forwarded no-reply address.
//
// Deliberately narrow: info@, sales@ and hello@ are common on real leads and are NOT bulk.

const NO_REPLY_LOCAL = /^(no-?reply|do-?not-?reply|donotreply|bounce|bounces|mailer-daemon|postmaster|newsletter|newsletters|marketing|promotions?|campaigns?|notifications?|mailer)$/i;

// Returns the hint reason string, or null when the message shows no bulk signal.
export function bulkHintReason(headers, fromEmail) {
  if (headers?.listUnsubscribe) return 'List-Unsubscribe header';
  const local = String(fromEmail || '').split('@')[0];
  return local && NO_REPLY_LOCAL.test(local) ? `No-reply sender (${fromEmail})` : null;
}