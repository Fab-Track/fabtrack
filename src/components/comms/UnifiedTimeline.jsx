import React, { useMemo } from "react";
import { Activity } from "lucide-react";
import { format, parseISO, isValid } from "date-fns";
import CallLogRow from "@/components/calls/CallLogRow";
import MessageMedia from "@/components/comms/MessageMedia";
import { mergeTimeline } from "@/lib/conversationActivity";

function TimelineBubble({ item, customerName }) {
  const msg = item.raw;
  const isInbound = item.direction === "inbound";

  return (
    <div className={`flex flex-col ${isInbound ? "items-start" : "items-end"} mb-3`}>
      <div className="max-w-[80%]">
        <p className={`text-[10px] text-muted-foreground mb-1 ${isInbound ? "pl-1" : "pr-1 text-right"}`}>
          {isInbound ? (msg.from_name || customerName || "Customer") : (msg.from_name || "Your Team")}
          {msg.channel === "Email" && msg.subject ? ` · ${msg.subject}` : ""}
        </p>
        {msg.attachments?.length > 0 && (
          <div className={isInbound ? "" : "flex justify-end"}>
            <MessageMedia attachments={msg.attachments} />
          </div>
        )}
        {msg.body?.trim() && (
          <div className={`px-3.5 py-2.5 rounded-2xl text-sm leading-relaxed whitespace-pre-wrap ${
            isInbound
              ? "bg-muted text-foreground rounded-tl-sm"
              : "bg-primary text-primary-foreground rounded-tr-sm"
          }`}>
            {msg.body}
          </div>
        )}
        <div className={`flex items-center gap-1.5 mt-1 ${isInbound ? "pl-1" : "pr-1 justify-end"}`}>
          {isValid(parseISO(item.at)) && (
            <span className="text-[10px] text-muted-foreground">{format(parseISO(item.at), "MMM d, h:mm a")}</span>
          )}
          {!isInbound && <span className="text-[10px] text-muted-foreground">Sent</span>}
        </div>
      </div>
    </div>
  );
}

// All tab: calls, texts and email in one chronological stream, newest at the bottom.
export default function UnifiedTimeline({ customer, messages = [], callLogs = [] }) {
  const items = useMemo(() => mergeTimeline(messages, callLogs), [messages, callLogs]);

  if (items.length === 0) {
    return (
      <div className="flex flex-col items-center justify-center py-16 text-center text-muted-foreground">
        <Activity className="w-8 h-8 mb-2 opacity-30" />
        <p className="text-sm">No activity yet.</p>
      </div>
    );
  }

  return (
    <div className="px-4 py-4">
      {items.map(item => (
        item.kind === "call" ? (
          <div key={`call-${item.id}`} className="border-b last:border-0">
            <CallLogRow log={item.raw} />
          </div>
        ) : (
          <TimelineBubble key={`msg-${item.id}`} item={item} customerName={customer?.name} />
        )
      ))}
    </div>
  );
}