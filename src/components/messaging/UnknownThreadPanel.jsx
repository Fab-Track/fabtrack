import React, { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { base44 } from "@/api/base44Client";
import { ArrowLeft, MessageSquare, Phone, UserPlus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { formatPhoneDisplay } from "@/lib/phoneFormat";
import CustomerSMSThread from "@/components/comms/CustomerSMSThread";
import CallThreadView from "@/components/comms/CallThreadView";
import LinkCustomerDialog from "@/components/messaging/LinkCustomerDialog";
import ConversationStatusMenu from "@/components/messaging/ConversationStatusMenu";

// Thread for a number that is not on file yet: the same SMS thread and call history, plus the
// one action that matters — turning it into a customer thread.
export default function UnknownThreadPanel({ conversation, isMobile, onBack, onLinked }) {
  const [tab, setTab] = useState("SMS");
  const [linkOpen, setLinkOpen] = useState(false);

  const phone = conversation?.phone || null;
  const email = conversation?.email || null;
  const label = formatPhoneDisplay(phone) || email || "Unknown number";

  // Calls of this thread, read by conversation_id from the canonical row.
  const { data: calls = [] } = useQuery({
    queryKey: ["callLogs", "conversation", conversation?.conversationId],
    queryFn: () => base44.entities.CallLog.filter(
      { conversation_id: conversation.conversationId }, "-started_at", 100,
    ),
    enabled: !!conversation?.conversationId,
  });

  const TABS = [
    { id: "SMS", label: "SMS", icon: MessageSquare },
    { id: "Calls", label: "Calls", icon: Phone },
  ];

  return (
    <div className="flex flex-col h-full overflow-hidden">
      <div className="flex items-center justify-between gap-2 px-4 py-2.5 border-b bg-muted/20 shrink-0">
        <div className="flex items-center gap-2 min-w-0">
          {isMobile && (
            <button onClick={onBack} className="p-1 rounded hover:bg-muted">
              <ArrowLeft className="w-4 h-4" />
            </button>
          )}
          <div className="min-w-0">
            <p className="text-sm font-semibold truncate">{label}</p>
            <p className="text-[11px] text-muted-foreground">Not linked to a customer</p>
          </div>
        </div>
        <div className="flex items-center gap-1.5 shrink-0">
          <ConversationStatusMenu
            conversationId={conversation?.conversationId}
            status={conversation?.status || "open"}
          />
          {(phone || email) && (
            <Button
              size="sm"
              variant="outline"
              onClick={() => setLinkOpen(true)}
              className="h-7 text-xs gap-1.5 shrink-0"
            >
              <UserPlus className="w-3 h-3" /> Add Customer
            </Button>
          )}
        </div>
      </div>

      <div className="flex gap-0 border-b shrink-0">
        {TABS.map((t) => {
          const Icon = t.icon;
          return (
            <button
              key={t.id}
              onClick={() => setTab(t.id)}
              className={cn(
                "flex items-center gap-1.5 px-4 py-2.5 text-sm font-medium border-b-2 transition-colors -mb-px",
                tab === t.id
                  ? "border-primary text-foreground"
                  : "border-transparent text-muted-foreground hover:text-foreground"
              )}
            >
              <Icon className="w-3.5 h-3.5" />
              {t.label}
            </button>
          );
        })}
      </div>

      <div className="flex-1 min-h-0">
        {tab === "SMS" && <CustomerSMSThread threadPhone={phone} />}
        {tab === "Calls" && (
          <div className="h-full overflow-y-auto">
            <CallThreadView callLogs={calls} />
          </div>
        )}
      </div>

      <LinkCustomerDialog
        key={conversation?.key || "none"}
        open={linkOpen}
        onClose={() => setLinkOpen(false)}
        phone={phone}
        email={email}
        onLinked={onLinked}
      />
    </div>
  );
}