import { useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import { base44 } from "@/api/base44Client";

const timeOf = (m) => m?.sent_at || m?.created_date || "";

// Strip any number of Re:/Fwd: prefixes so we can add exactly one "Re: ".
export function stripReplyPrefix(subject) {
  let s = (subject || "").trim();
  while (/^(re|fwd|fw)\s*:/i.test(s)) s = s.replace(/^(re|fwd|fw)\s*:\s*/i, "").trim();
  return s;
}

// The shop-side address of an email: outbound mail is from our inbox,
// inbound mail was delivered to our inbox.
function accountAddress(msg) {
  if (!msg) return "";
  return msg.direction === "outbound" ? (msg.from_email || "") : (msg.to_email || "");
}

// The customer-side address of an email.
function customerAddress(msg) {
  if (!msg) return "";
  return msg.direction === "outbound" ? (msg.to_email || "") : (msg.from_email || "");
}

// Email messages for one customer, grouped into Gmail threads (newest first).
export function useEmailThreads(customerId) {
  const { data: messages = [], isLoading } = useQuery({
    queryKey: ["commMessages", "email", customerId],
    queryFn: () => base44.entities.CommMessage.filter({ customer_id: customerId, channel: "Email" }),
    enabled: !!customerId,
    refetchInterval: 15000,
  });

  const threads = useMemo(() => {
    const groups = {};
    messages.forEach(m => {
      const key = m.gmail_thread_id || m.id;
      if (!groups[key]) groups[key] = [];
      groups[key].push(m);
    });

    return Object.entries(groups).map(([key, msgs]) => {
      const sorted = [...msgs].sort((a, b) => timeOf(a).localeCompare(timeOf(b)));
      const first = sorted[0];
      const last = sorted[sorted.length - 1];
      const lastInbound = [...sorted].reverse().find(m => m.direction === "inbound");
      const lastOutbound = [...sorted].reverse().find(m => m.direction !== "inbound");

      return {
        id: key,
        gmail_thread_id: last.gmail_thread_id || first.gmail_thread_id || null,
        messages: sorted,
        firstMessage: first,
        lastMessage: last,
        subject: stripReplyPrefix(last.subject || first.subject) || "(no subject)",
        accountId: last.email_account_id || first.email_account_id || null,
        accountEmail: accountAddress(last) || accountAddress(first),
        customerEmail: customerAddress(lastInbound) || customerAddress(lastOutbound) || customerAddress(last),
        lastMessageId: last.gmail_message_id || null,
        lastActivity: timeOf(last),
      };
    }).sort((a, b) => b.lastActivity.localeCompare(a.lastActivity));
  }, [messages]);

  return { threads, messages, isLoading };
}