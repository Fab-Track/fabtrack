// Exact SMS consent wording shown on web forms. Store this text with every opt-in.

export const CONSENT_TEXT =
  "I agree to receive text messages from High Country Metal Works about my project, quotes, and invoices. Msg & data rates may apply. Reply STOP to opt out, HELP for help.";

// Normalize a US/Canada-default phone to E.164 (mirrors base44/shared/telnyx.ts).
export function toE164(input) {
  if (!input) return null;
  const s = String(input).trim();
  if (s.startsWith("+")) return s.replace(/[^\d+]/g, "");
  const digits = s.replace(/\D/g, "");
  if (digits.length === 10) return `+1${digits}`;
  if (digits.length === 11 && digits.startsWith("1")) return `+${digits}`;
  return digits ? `+${digits}` : null;
}