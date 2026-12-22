import React from "react";
import { ArrowRight } from "lucide-react";
import { format, parseISO, isValid } from "date-fns";
import { cn } from "@/lib/utils";
import MessageMedia from "./MessageMedia";
import ChannelChip from "./ChannelChip";
import { stripReplyPrefix } from "./useEmailThreads";

const person = (name, email) => name || email || "";

// An email reads as a bordered card (subject header, from → to, body) so it can
// never be mistaken for a chat bubble.
export default function EmailCard({ msg, customerName, className }) {
  const isInbound = msg.direction === "inbound";
  const at = msg.sent_at || msg.created_date;
  const subject = stripReplyPrefix(msg.subject);

  const fromLabel = person(msg.from_name, msg.from_email)
    || (isInbound ? customerName || "Customer" : "Your team");
  const toLabel = person(msg.to_name, msg.to_email)
    || (isInbound ? "Shared Inbox" : customerName || "Customer");

  return (
    <div className={cn("flex mb-3", isInbound ? "justify-start" : "justify-end", className)}>
      <div className="w-full max-w-[85%] rounded-lg border border-l-4 border-border border-l-violet-500 bg-card shadow-sm overflow-hidden">
        <div className="px-3.5 py-2.5">
          <div className="flex items-center gap-1.5 mb-1.5">
            <ChannelChip channel="Email" />
            {msg.job_number && (
              <span className="text-[10px] px-1.5 py-0.5 rounded-full bg-blue-100 text-blue-700 font-medium whitespace-nowrap">
                {msg.job_number}
              </span>
            )}
            <span className="ml-auto text-[10px] text-muted-foreground whitespace-nowrap">
              {at && isValid(parseISO(at)) ? format(parseISO(at), "MMM d, h:mm a") : ""}
            </span>
            {!isInbound && <span className="text-[10px] text-muted-foreground">Sent</span>}
          </div>

          {subject && (
            <p className="text-sm font-semibold text-foreground leading-snug mb-1 break-words">
              {subject}
            </p>
          )}

          <div className="flex items-center gap-1 text-[10px] text-muted-foreground mb-2 min-w-0">
            <span className="truncate max-w-[45%]">{fromLabel}</span>
            <ArrowRight className="w-2.5 h-2.5 shrink-0" />
            <span className="truncate max-w-[45%]">{toLabel}</span>
          </div>

          {msg.attachments?.length > 0 && (
            <div className="mb-2">
              <MessageMedia attachments={msg.attachments} />
            </div>
          )}

          {msg.body?.trim() && (
            <div className="text-sm leading-relaxed whitespace-pre-wrap text-foreground break-words">
              {msg.body}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}