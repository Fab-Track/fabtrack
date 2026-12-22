import React, { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { base44 } from "@/api/base44Client";
import { RefreshCw } from "lucide-react";
import { toast } from "sonner";
import CustomerConversationList from "@/components/messaging/CustomerConversationList";
import CustomerConversationPanel from "@/components/messaging/CustomerConversationPanel";
import { useAuth } from "@/lib/AuthContext";
import { useAssignedSmsNumber } from "@/lib/useAssignedSmsNumber";

export default function Conversations() {
  const { user } = useAuth();
  const qc = useQueryClient();
  const { myAssignedNumber } = useAssignedSmsNumber(user?.email, true);
  const [selectedConv, setSelectedConv] = useState(null);
  const [mobileView, setMobileView] = useState("list"); // "list" | "thread"
  const [syncing, setSyncing] = useState(false);

  // Opening a thread clears its unread badge on the canonical Conversation row.
  const handleSelect = (conv) => {
    setSelectedConv(conv);
    setMobileView("thread");
    if (conv?.conversationId && conv.unreadCount > 0) {
      // Guarded endpoint: the entity itself is service-role write only.
      base44.functions.invoke("markConversationRead", { conversation_id: conv.conversationId })
        .then(() => qc.invalidateQueries({ queryKey: ["conversations"] }))
        .catch(() => {});
    }
  };

  // An unknown number just became a customer: keep the thread open under their name.
  const handleThreadLinked = async (customer) => {
    if (!customer?.id) return;
    qc.invalidateQueries({ queryKey: ["conversations"] });
    let linked = null;
    try {
      const page = await base44.entities.Conversation.filter(
        { customer_id: customer.id }, { sort: "-last_activity_at", limit: 1 },
      );
      linked = (Array.isArray(page) ? page[0] : page?.items?.[0]) || null;
    } catch {
      linked = null;
    }
    setSelectedConv({
      key: linked?.id || `customer:${customer.id}`,
      conversationId: linked?.id || null,
      customerId: customer.id,
      customer,
      isUnknown: false,
    });
    setMobileView("thread");
  };

  // Manual force-sync. New mail also arrives on its own via the scheduled
  // "Email Inbox Auto-Sync" workflow — both run the same ingestion.
  async function handleSyncEmail() {
    setSyncing(true);
    try {
      const resp = await base44.functions.invoke("syncConversationEmails", {});
      if (resp.data?.ok) {
        const n = resp.data.synced || 0;
        toast.success(n > 0 ? `Synced ${n} new email${n === 1 ? "" : "s"}` : "No new email");
        qc.invalidateQueries({ queryKey: ["commMessages"] });
        qc.invalidateQueries({ queryKey: ["commMessages-all"] });
      } else {
        toast.error(resp.data?.error || "Sync failed");
      }
    } catch (err) {
      toast.error(err.response?.data?.error || err.message || "Sync failed");
    } finally {
      setSyncing(false);
    }
  }

  return (
    <div className="h-[calc(100vh-56px)] md:h-screen flex overflow-hidden">
      {/* Left panel — customer conversation list */}
      <div className={`
        ${mobileView === "thread" ? "hidden" : "flex"} md:flex
        w-full md:w-72 lg:w-80 flex-col shrink-0
        border-r bg-card overflow-hidden
      `}>
        <div className="px-4 pt-4 pb-2 border-b shrink-0">
          <div className="flex items-center justify-between">
            <h2 className="font-semibold text-sm text-foreground">Conversations</h2>
            <button
              onClick={handleSyncEmail}
              disabled={syncing}
              title="Force email sync"
              className="text-muted-foreground hover:text-foreground p-1 rounded-md hover:bg-muted disabled:opacity-50"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${syncing ? "animate-spin" : ""}`} />
            </button>
          </div>
          <p className="text-xs text-muted-foreground mt-0.5">External customer calls, texts & email</p>
        </div>
        <div className="flex-1 overflow-hidden flex flex-col min-h-0">
          <CustomerConversationList
            selectedKey={selectedConv?.key}
            onSelect={handleSelect}
            currentUser={user}
            myAssignedNumber={myAssignedNumber}
            onThreadLinked={handleThreadLinked}
          />
        </div>
      </div>

      {/* Right panel — thread view */}
      <div className={`
        ${mobileView === "list" ? "hidden" : "flex"} md:flex
        flex-1 flex-col overflow-hidden
      `}>
        <CustomerConversationPanel
          customer={selectedConv?.customer}
          conversation={selectedConv}
          isMobile={mobileView === "thread"}
          onBack={() => setMobileView("list")}
          onLinked={handleThreadLinked}
        />
      </div>
    </div>
  );
}