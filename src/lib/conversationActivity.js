// Unified customer timeline helpers — one activity stream per customer made of
// CommMessage rows (SMS + email) and CallLog rows (calls).

import { parseISO, isValid } from "date-fns";

// When the activity happened: a call's start time, a message's sent/created time.
export function itemTime(item, kind) {
  return kind === "call"
    ? (item.started_at || item.created_date)
    : (item.sent_at || item.created_date);
}

export function formatCallDuration(seconds) {
  const total = Math.round(Number(seconds) || 0);
  if (total <= 0) return "";
  const m = Math.floor(total / 60);
  const s = total % 60;
  return `${m}:${String(s).padStart(2, "0")}`;
}

// One-line preview for a call row in the left list.
export function callPreview(log) {
  if (!log) return "";
  if (log.status === "missed") return "Missed call";
  if (log.status === "voicemail") {
    const dur = formatCallDuration(log.duration_seconds);
    return dur ? `Voicemail · ${dur}` : "Voicemail";
  }
  const dir = log.direction === "inbound" ? "Incoming call" : "Outgoing call";
  const dur = formatCallDuration(log.duration_seconds);
  return dur ? `${dir} · ${dur}` : dir;
}

/**
 * Merge messages and calls into one chronological stream (oldest first).
 * Each entry: { kind: "message" | "call", id, at, direction, status, raw }
 */
export function mergeTimeline(messages = [], calls = []) {
  const items = [
    ...messages.map(m => ({
      kind: "message",
      id: m.id,
      at: itemTime(m, "message"),
      direction: m.direction === "inbound" ? "inbound" : "outbound",
      status: m.status,
      raw: m,
    })),
    ...calls.map(c => ({
      kind: "call",
      id: c.id,
      at: itemTime(c, "call"),
      direction: c.direction === "inbound" ? "inbound" : "outbound",
      status: c.status,
      raw: c,
    })),
  ];

  return items
    .filter(i => i.at && isValid(parseISO(i.at)))
    .sort((a, b) => parseISO(a.at) - parseISO(b.at));
}

function isOutboundReply(item) {
  if (item.direction !== "outbound") return false;
  // A draft or a failed send does not answer the customer.
  if (item.kind === "message" && ["draft", "failed"].includes(item.status)) return false;
  return true;
}

/**
 * Unread inbound of any type: an inbound message, or a missed/voicemail inbound
 * call, that has no later outbound from the shop.
 */
export function countUnread(timeline) {
  let count = 0;
  timeline.forEach((item, index) => {
    if (item.direction !== "inbound") return;
    if (item.kind === "call" && !["missed", "voicemail"].includes(item.status)) return;
    const replied = timeline.slice(index + 1).some(isOutboundReply);
    if (!replied) count++;
  });
  return count;
}