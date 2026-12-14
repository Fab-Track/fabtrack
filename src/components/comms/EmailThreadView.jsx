import React, { useEffect, useState } from "react";
import { Mail } from "lucide-react";
import { format, parseISO, isValid } from "date-fns";
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from "@/components/ui/select";
import { useEmailThreads } from "./useEmailThreads";
import EmailReplyComposer from "./EmailReplyComposer";

function EmailBubble({ msg, customerName }) {
  const isInbound = msg.direction === "inbound";
  const at = msg.sent_at || msg.created_date;

  return (
    <div className={`flex flex-col ${isInbound ? "items-start" : "items-end"} mb-3`}>
      <div className="max-w-[80%]">
        <p className={`text-[10px] text-muted-foreground mb-1 ${isInbound ? "pl-1" : "pr-1 text-right"}`}>
          {isInbound ? (msg.from_name || customerName || "Customer") : (msg.from_name || "Your Team")}
          {isInbound && msg.from_email ? ` · ${msg.from_email}` : ""}
        </p>
        <div className={`px-3.5 py-2.5 rounded-2xl text-sm leading-relaxed whitespace-pre-wrap ${
          isInbound
            ? "bg-muted text-foreground rounded-tl-sm"
            : "bg-primary text-primary-foreground rounded-tr-sm"
        }`}>
          {msg.body}
        </div>
        <div className={`flex items-center gap-1.5 mt-1 ${isInbound ? "pl-1" : "pr-1 justify-end"}`}>
          {at && isValid(parseISO(at)) && (
            <span className="text-[10px] text-muted-foreground">{format(parseISO(at), "MMM d, h:mm a")}</span>
          )}
          {!isInbound && <span className="text-[10px] text-muted-foreground">Sent</span>}
        </div>
      </div>
    </div>
  );
}

// Email tab: the customer's Gmail threads with an in-thread reply composer.
export default function EmailThreadView({ customer }) {
  const { threads, isLoading } = useEmailThreads(customer?.id);
  const [activeId, setActiveId] = useState(null);

  useEffect(() => {
    if (!activeId && threads.length > 0) setActiveId(threads[0].id);
  }, [threads, activeId]);

  const active = threads.find(t => t.id === activeId) || threads[0] || null;

  if (isLoading) {
    return <p className="text-sm text-muted-foreground p-4">Loading emails…</p>;
  }

  if (threads.length === 0) {
    return (
      <div className="flex flex-col items-center justify-center py-16 text-center text-muted-foreground">
        <Mail className="w-8 h-8 mb-2 opacity-30" />
        <p className="text-sm">No email history yet.</p>
        <p className="text-xs mt-1">Use Compose to send the first email.</p>
      </div>
    );
  }

  return (
    <div className="flex flex-col h-full">
      <div className="flex items-center justify-between gap-2 px-4 py-2.5 border-b bg-muted/20 shrink-0">
        <div className="min-w-0">
          <p className="text-sm font-semibold truncate">{active?.subject}</p>
          <p className="text-xs text-muted-foreground">
            {active?.messages.length} message{active?.messages.length === 1 ? "" : "s"} in this thread
          </p>
        </div>
        {threads.length > 1 && (
          <Select value={active?.id} onValueChange={setActiveId}>
            <SelectTrigger className="h-7 w-52 text-xs shrink-0">
              <SelectValue placeholder="Choose thread" />
            </SelectTrigger>
            <SelectContent>
              {threads.map(t => (
                <SelectItem key={t.id} value={t.id} className="text-xs">
                  {t.subject}
                  {t.lastActivity && isValid(parseISO(t.lastActivity))
                    ? ` · ${format(parseISO(t.lastActivity), "MMM d")}`
                    : ""}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        )}
      </div>

      <div className="flex-1 overflow-y-auto px-4 py-4">
        {(active?.messages || []).map(msg => (
          <EmailBubble key={msg.id} msg={msg} customerName={customer?.name} />
        ))}
      </div>

      <EmailReplyComposer customer={customer} thread={active} />
    </div>
  );
}