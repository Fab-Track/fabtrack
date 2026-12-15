import React, { useMemo } from "react";
import { ArrowLeft } from "lucide-react";
import CustomerCommTab from "@/components/comms/CustomerCommTab";
import CallButton from "@/components/calls/CallButton";
import UnknownThreadPanel from "@/components/messaging/UnknownThreadPanel";

// The thread's own number: the counterpart on the most recent message or call that has one.
function resolveThreadPhone(conversation) {
  const msgs = [...(conversation?.msgs || [])].sort((a, b) =>
    ((b.sent_at || b.created_date) || "").localeCompare((a.sent_at || a.created_date) || "")
  );
  for (const m of msgs) {
    const phone = m.direction === "inbound" ? m.from_phone : m.to_phone;
    if (phone) return phone;
  }

  // Call-only customers have no messages — fall back to the call's other party.
  const calls = [...(conversation?.calls || [])].sort((a, b) =>
    ((b.started_at || b.created_date) || "").localeCompare((a.started_at || a.created_date) || "")
  );
  for (const c of calls) {
    const phone = c.direction === "inbound" ? c.from_e164 : c.to_e164;
    if (phone) return phone;
  }

  return null;
}

export default function CustomerConversationPanel({ customer, conversation = null, isMobile, onBack, onLinked }) {
  const threadPhone = useMemo(() => resolveThreadPhone(conversation), [conversation]);

  // A number with no customer record yet: same history, but labelled by the number itself.
  if (conversation?.isUnknown) {
    return (
      <UnknownThreadPanel
        conversation={conversation}
        isMobile={isMobile}
        onBack={onBack}
        onLinked={onLinked}
      />
    );
  }

  if (!customer) {
    return (
      <div className="flex-1 flex items-center justify-center text-muted-foreground">
        <div className="text-center">
          <p className="text-sm font-medium">Select a conversation</p>
          <p className="text-xs mt-1">Choose a customer from the list to view their messages.</p>
        </div>
      </div>
    );
  }

  return (
    <div className="flex flex-col h-full overflow-hidden">
      {/* Mobile back button */}
      {isMobile && (
        <div className="flex items-center gap-2 px-3 py-2.5 border-b shrink-0">
          <button onClick={onBack} className="p-1 rounded hover:bg-muted">
            <ArrowLeft className="w-4 h-4" />
          </button>
          <span className="text-sm font-semibold">{customer.name}</span>
        </div>
      )}

      <div className="flex-1 overflow-hidden">
        <CustomerCommTab
          customer={customer}
          callButton={
            threadPhone ? (
              <CallButton customer={customer} conversationPhone={threadPhone} />
            ) : null
          }
        />
      </div>
    </div>
  );
}