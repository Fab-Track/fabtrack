import React, { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { base44 } from "@/api/base44Client";
import { Button } from "@/components/ui/button";
import { MessageSquare, Mail, Phone, Send, Star, AlertCircle, ExternalLink } from "lucide-react";
import { Link } from "react-router-dom";
import { format, parseISO, isValid, differenceInMinutes } from "date-fns";
import CustomerSMSThread from "./CustomerSMSThread";
import MessageComposerModal from "./MessageComposerModal";
import CallThreadView from "./CallThreadView";
import UnifiedTimeline from "./UnifiedTimeline";
import { useConversationStar } from "@/hooks/useConversationStar";
import EmailThreadView from "./EmailThreadView";
import EmailReplyComposer from "./EmailReplyComposer";
import { useEmailThreads } from "./useEmailThreads";
import ThreadJobLink from "@/components/messaging/ThreadJobLink";
import ConversationStatusMenu from "@/components/messaging/ConversationStatusMenu";

const timeOf = (m) => m?.sent_at || m?.created_date || "";

// ── Summary header — computed across ALL channels (call + SMS + email) ─────────
function CommSummaryHeader({ customer, messages, callLogs, onCompose, callButton = null, starred = false, onToggleStar, jobLink = null, statusMenu = null }) {
  const sentCount = messages.filter(m => m.direction !== "inbound" && m.status !== "draft").length;

  // Every inbound/outbound touch on the customer's timeline, oldest first.
  const activities = useMemo(() => {
    const fromMessages = messages
      .filter(m => !(m.direction !== "inbound" && m.status === "draft"))
      .map(m => ({
        direction: m.direction === "inbound" ? "inbound" : "outbound",
        at: timeOf(m),
      }));

    const fromCalls = callLogs.map(c => ({
      direction: c.direction === "inbound" ? "inbound" : "outbound",
      at: c.started_at || c.created_date,
    }));

    return [...fromMessages, ...fromCalls]
      .filter(a => a.at && isValid(parseISO(a.at)))
      .sort((a, b) => parseISO(a.at) - parseISO(b.at));
  }, [messages, callLogs]);

  const lastActivity = activities[activities.length - 1];
  const awaitingReply = lastActivity?.direction === "inbound";

  // Avg response: elapsed time from each inbound touch to the shop's next outbound.
  const responseTimes = [];
  activities.forEach((activity, index) => {
    if (activity.direction !== "inbound") return;
    const nextOutbound = activities.slice(index + 1).find(a => a.direction === "outbound");
    if (nextOutbound) {
      responseTimes.push(differenceInMinutes(parseISO(nextOutbound.at), parseISO(activity.at)));
    }
  });
  const avgResponse = responseTimes.length > 0
    ? Math.round(responseTimes.reduce((a, b) => a + b, 0) / responseTimes.length)
    : null;

  const formatAvgResponse = (mins) => {
    if (mins < 60) return `${mins}m`;
    if (mins < 1440) return `${Math.round(mins / 60)}h`;
    return `${Math.round(mins / 1440)}d`;
  };

  return (
    <div className="px-4 pt-4 pb-3 border-b bg-muted/20">
      <div className="flex items-center justify-between mb-3">
        <div className="flex items-center gap-1.5 min-w-0">
          <h3 className="text-sm font-semibold text-foreground">Communication Summary</h3>
          <button
            onClick={onToggleStar}
            title={starred ? "Remove star" : "Star this customer"}
            className={`p-0.5 rounded transition-colors ${starred ? "text-amber-500" : "text-muted-foreground/40 hover:text-amber-500"}`}
          >
            <Star className={`w-3.5 h-3.5 ${starred ? "fill-amber-500" : ""}`} />
          </button>
        </div>
        <div className="flex items-center gap-2">
          {statusMenu}
          {jobLink}
          {customer?.id && (
            <Button asChild size="sm" variant="outline" className="h-7 text-xs gap-1.5">
              <Link to={`/customers?id=${customer.id}`} title="Open customer profile">
                <ExternalLink className="w-3 h-3" /> Profile
              </Link>
            </Button>
          )}
          {callButton}
          <Button size="sm" onClick={onCompose} className="h-7 text-xs gap-1.5">
            <Send className="w-3 h-3" /> Compose
          </Button>
        </div>
      </div>
      <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
        <div className="bg-card rounded-lg border px-3 py-2">
          <p className="text-[10px] text-muted-foreground uppercase tracking-wide">Messages Sent</p>
          <p className="text-lg font-bold mt-0.5">{sentCount}</p>
        </div>
        <div className="bg-card rounded-lg border px-3 py-2">
          <p className="text-[10px] text-muted-foreground uppercase tracking-wide">Last Contact</p>
          <p className="text-sm font-semibold mt-0.5 truncate">
            {lastActivity ? format(parseISO(lastActivity.at), "MMM d, h:mm a") : "—"}
          </p>
        </div>
        <div className="bg-card rounded-lg border px-3 py-2">
          <p className="text-[10px] text-muted-foreground uppercase tracking-wide">Awaiting Reply</p>
          <p className={`text-lg font-bold mt-0.5 ${awaitingReply ? "text-orange-500" : ""}`}>
            {awaitingReply ? (
              <span className="flex items-center gap-1">1 <AlertCircle className="w-3.5 h-3.5" /></span>
            ) : "—"}
          </p>
        </div>
        <div className="bg-card rounded-lg border px-3 py-2">
          <p className="text-[10px] text-muted-foreground uppercase tracking-wide">Avg Response</p>
          <p className="text-sm font-semibold mt-0.5">
            {avgResponse !== null ? formatAvgResponse(avgResponse) : "—"}
          </p>
        </div>
      </div>
    </div>
  );
}

// ── All channel view: full history plus the email reply composer ───────────────
function AllChannelView({ customer, messages, callLogs }) {
  const { threads } = useEmailThreads(customer?.id);
  const latestThread = threads[0] || null;

  return (
    <div className="flex flex-col h-full">
      <div className="flex-1 overflow-y-auto">
        <UnifiedTimeline customer={customer} messages={messages} callLogs={callLogs} />
      </div>
      {latestThread && <EmailReplyComposer customer={customer} thread={latestThread} />}
    </div>
  );
}

// ── Main Component ────────────────────────────────────────────────────────────
export default function CustomerCommTab({ customer, callButton = null, conversationId = null }) {
  const [activeChannel, setActiveChannel] = useState("SMS");
  const [composerOpen, setComposerOpen] = useState(false);

  // The thread row itself: by id when the page handed one over, else the customer's canonical thread.
  const { data: resolvedConversation } = useQuery({
    queryKey: ["conversation", conversationId || `customer:${customer?.id}`],
    queryFn: async () => {
      if (conversationId) return base44.entities.Conversation.get(conversationId);
      const page = await base44.entities.Conversation.filter(
        { customer_id: customer.id }, { sort: "-last_activity_at", limit: 1 },
      );
      return (Array.isArray(page) ? page[0] : page?.items?.[0]) || null;
    },
    enabled: !!conversationId || !!customer?.id,
  });

  const threadId = conversationId || resolvedConversation?.id || null;
  const { starred, toggle: toggleStar } = useConversationStar(threadId);

  // The open thread's items, read by conversation_id. Before the thread resolves, the customer's
  // own rows are shown so history is never hidden.
  const { data: messages = [] } = useQuery({
    queryKey: ["commMessages", "thread", threadId || customer?.id],
    queryFn: () => threadId
      ? base44.entities.CommMessage.filter({ conversation_id: threadId })
      : base44.entities.CommMessage.filter({ customer_id: customer.id }),
    enabled: !!threadId || !!customer?.id,
    refetchInterval: 15000,
  });

  const { data: callLogs = [] } = useQuery({
    queryKey: ["callLogs", "thread", threadId || customer?.id],
    queryFn: () => threadId
      ? base44.entities.CallLog.filter({ conversation_id: threadId }, "-started_at", 100)
      : base44.entities.CallLog.filter({ customer_id: customer.id }, "-started_at", 100),
    enabled: !!threadId || !!customer?.id,
    refetchInterval: 30000,
  });

  const CHANNELS = [
    { id: "SMS", label: "SMS", icon: MessageSquare },
    { id: "Email", label: "Email", icon: Mail },
    { id: "Calls", label: "Calls", icon: Phone },
    { id: "All", label: "All", icon: null },
  ];

  return (
    <div className="flex flex-col h-full min-h-[500px]">
      {/* Summary header */}
      <CommSummaryHeader
        customer={customer}
        messages={messages}
        callLogs={callLogs}
        onCompose={() => setComposerOpen(true)}
        callButton={callButton}
        starred={starred}
        onToggleStar={toggleStar}
        jobLink={<ThreadJobLink conversationId={threadId} customerId={customer?.id} />}
        statusMenu={
          <ConversationStatusMenu
            conversationId={threadId}
            status={resolvedConversation?.status || "open"}
          />
        }
      />

      {/* Channel tab switcher */}
      <div className="flex gap-0 border-b shrink-0">
        {CHANNELS.map(ch => {
          const Icon = ch.icon;
          return (
            <button
              key={ch.id}
              onClick={() => setActiveChannel(ch.id)}
              className={`flex items-center gap-1.5 px-4 py-2.5 text-sm font-medium border-b-2 transition-colors -mb-px ${
                activeChannel === ch.id
                  ? "border-primary text-foreground"
                  : "border-transparent text-muted-foreground hover:text-foreground"
              }`}
            >
              {Icon && <Icon className="w-3.5 h-3.5" />}
              {ch.label}
            </button>
          );
        })}
      </div>

      {/* Content */}
      <div className="flex-1 min-h-0">
        {activeChannel === "SMS" && (
          <CustomerSMSThread customer={customer} />
        )}
        {activeChannel === "Email" && (
          <EmailThreadView customer={customer} />
        )}
        {activeChannel === "Calls" && (
          <CallThreadView callLogs={callLogs} />
        )}
        {activeChannel === "All" && (
          <AllChannelView customer={customer} messages={messages} callLogs={callLogs} />
        )}
      </div>

      <MessageComposerModal
        open={composerOpen}
        onClose={() => setComposerOpen(false)}
        customer={customer}
        onSent={() => {}}
      />
    </div>
  );
}