import React, { useMemo, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { base44 } from "@/api/base44Client";
import { MessageSquare, Mail, Phone, Search, Star } from "lucide-react";
import { cn } from "@/lib/utils";
import { formatDistanceToNowStrict, parseISO, isValid } from "date-fns";
import { formatPhoneDisplay } from "@/lib/phoneFormat";
import { toast } from "sonner";
import { mergeTimeline, countUnread, callPreview } from "@/lib/conversationActivity";
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from "@/components/ui/select";

const FILTERS = [
  { id: "all", label: "All" },
  { id: "calls", label: "Calls" },
  { id: "SMS", label: "SMS" },
  { id: "Email", label: "Email" },
  { id: "unread", label: "Unread" },
  { id: "awaiting", label: "Awaiting Reply" },
  { id: "starred", label: "Starred" },
];

const SORTS = [
  { id: "recent", label: "Most recent" },
  { id: "awaiting_oldest", label: "Oldest awaiting reply" },
  { id: "name", label: "Name (A–Z)" },
];

function formatTime(dateStr) {
  if (!dateStr) return "";
  const d = parseISO(dateStr);
  if (!isValid(d)) return "";
  return formatDistanceToNowStrict(d, { addSuffix: true });
}

function CustomerRow({ conversation, isSelected, onClick, onToggleStar }) {
  const { customer, lastItem, unreadCount } = conversation;
  const starred = !!customer?.is_starred;

  // Preview text = the single most recent activity of any type.
  const preview = useMemo(() => {
    if (!lastItem) return "";
    if (lastItem.kind === "call") return callPreview(lastItem.raw);
    const text = lastItem.raw.body || lastItem.raw.subject || "";
    return `${lastItem.direction !== "inbound" ? "You: " : ""}${text}`;
  }, [lastItem]);

  const Icon = lastItem?.kind === "call"
    ? Phone
    : lastItem?.raw?.channel === "Email" ? Mail : MessageSquare;

  return (
    <div
      onClick={onClick}
      className={cn(
        "w-full flex items-start gap-2.5 px-3 py-2.5 text-left transition-colors hover:bg-muted/60 cursor-pointer",
        isSelected && "bg-primary/10 border-r-2 border-primary"
      )}
    >
      {/* Channel icon of the most recent activity */}
      <div className="shrink-0 mt-0.5">
        <Icon className="w-3.5 h-3.5 text-muted-foreground" />
      </div>

      <div className="flex-1 min-w-0">
        <div className="flex items-center justify-between gap-1">
          <span className={cn(
            "text-xs font-medium truncate",
            unreadCount > 0 ? "font-semibold text-foreground" : "text-foreground/80",
            isSelected && "text-foreground"
          )}>
            {customer?.name || "Unknown Customer"}
          </span>
          <div className="flex items-center gap-1 shrink-0">
            {lastItem?.at && (
              <span className="text-[10px] text-muted-foreground whitespace-nowrap">{formatTime(lastItem.at)}</span>
            )}
            {unreadCount > 0 && (
              <span className="bg-orange-500 text-white text-[10px] font-bold px-1.5 py-0.5 rounded-full min-w-[18px] text-center">
                {unreadCount > 9 ? "9+" : unreadCount}
              </span>
            )}
            <button
              onClick={(e) => { e.stopPropagation(); onToggleStar(customer); }}
              title={starred ? "Remove star" : "Star this customer"}
              className={cn(
                "p-0.5 rounded transition-colors",
                starred ? "text-amber-500" : "text-muted-foreground/40 hover:text-amber-500"
              )}
            >
              <Star className={cn("w-3.5 h-3.5", starred && "fill-amber-500")} />
            </button>
          </div>
        </div>

        {/* Most recent activity preview */}
        {preview && (
          <p className="text-[11px] text-muted-foreground truncate mt-0.5">{preview}</p>
        )}

        {/* Job tag */}
        {lastItem?.raw?.job_number && (
          <span className="inline-block mt-0.5 text-[10px] px-1.5 py-0.5 rounded-full bg-blue-100 text-blue-700 font-medium truncate max-w-full">
            {lastItem.raw.job_number}
          </span>
        )}
      </div>
    </div>
  );
}

export default function CustomerConversationList({ selectedCustomerId, onSelect, currentUser, myAssignedNumber }) {
  const qc = useQueryClient();
  const [search, setSearch] = useState("");
  const [activeFilter, setActiveFilter] = useState("all");
  const [sortBy, setSortBy] = useState("recent");

  const isOwner = ["admin", "owner"].includes(currentUser?.role?.toLowerCase() || "");

  const { data: messages = [], isLoading } = useQuery({
    queryKey: ["commMessages-all"],
    queryFn: () => base44.entities.CommMessage.list("-created_date", 500),
    refetchInterval: 15000,
  });

  const { data: callLogs = [] } = useQuery({
    queryKey: ["callLogs-all"],
    queryFn: () => base44.entities.CallLog.list("-started_at", 500),
    refetchInterval: 15000,
  });

  const { data: customers = [] } = useQuery({
    queryKey: ["customers-list"],
    queryFn: () => base44.entities.Customer.list("name", 500),
    staleTime: 60000,
  });

  const customerMap = useMemo(() => {
    const m = {};
    customers.forEach(c => { m[c.id] = c; });
    return m;
  }, [customers]);

  const normalizePhone = (p) => (p || "").replace(/\D/g, "");
  const myPhoneNorm = normalizePhone(myAssignedNumber || "");

  // One row per customer, built from BOTH messages and calls.
  const conversations = useMemo(() => {
    const onMyNumber = (from, to) => {
      if (isOwner || !myPhoneNorm) return true;
      return normalizePhone(from) === myPhoneNorm || normalizePhone(to) === myPhoneNorm;
    };

    const groupedMsgs = {};
    messages.forEach(msg => {
      if (!msg.customer_id) return;
      if (!onMyNumber(msg.from_phone, msg.to_phone)) return;
      if (!groupedMsgs[msg.customer_id]) groupedMsgs[msg.customer_id] = [];
      groupedMsgs[msg.customer_id].push(msg);
    });

    const groupedCalls = {};
    callLogs.forEach(call => {
      if (!call.customer_id) return;
      if (!onMyNumber(call.from_e164, call.to_e164)) return;
      if (!groupedCalls[call.customer_id]) groupedCalls[call.customer_id] = [];
      groupedCalls[call.customer_id].push(call);
    });

    const customerIds = new Set([
      ...Object.keys(groupedMsgs),
      ...Object.keys(groupedCalls),
    ]);

    return [...customerIds].map(customerId => {
      const msgs = groupedMsgs[customerId] || [];
      const calls = groupedCalls[customerId] || [];
      const timeline = mergeTimeline(msgs, calls);
      const lastItem = timeline[timeline.length - 1] || null;
      const lastInboundAt = [...timeline].reverse().find(i => i.direction === "inbound")?.at || null;
      const fallbackName = msgs[0]?.customer_name
        || formatPhoneDisplay(lastItem?.raw?.from_e164 || lastItem?.raw?.to_e164)
        || "Unknown Customer";

      return {
        customerId,
        customer: customerMap[customerId] || { id: customerId, name: fallbackName },
        msgs,
        calls,
        timeline,
        lastItem,
        lastActivityAt: lastItem?.at || null,
        lastInboundAt,
        unreadCount: countUnread(timeline),
        awaiting: lastItem?.direction === "inbound",
        hasCalls: calls.length > 0,
        hasSMS: msgs.some(m => m.channel === "SMS"),
        hasEmail: msgs.some(m => m.channel === "Email"),
      };
    });
  }, [messages, callLogs, customerMap, isOwner, myPhoneNorm]);

  // Filters only narrow WHICH customers appear; they never change the sort.
  const visible = useMemo(() => {
    let result = conversations;

    if (activeFilter === "calls") result = result.filter(c => c.hasCalls);
    else if (activeFilter === "SMS") result = result.filter(c => c.hasSMS);
    else if (activeFilter === "Email") result = result.filter(c => c.hasEmail);
    else if (activeFilter === "unread") result = result.filter(c => c.unreadCount > 0);
    else if (activeFilter === "awaiting") result = result.filter(c => c.awaiting);
    else if (activeFilter === "starred") result = result.filter(c => !!c.customer?.is_starred);

    if (search.trim()) {
      const q = search.toLowerCase();
      result = result.filter(c => {
        const preview = c.lastItem?.kind === "call"
          ? callPreview(c.lastItem.raw)
          : (c.lastItem?.raw?.body || c.lastItem?.raw?.subject || "");
        return c.customer?.name?.toLowerCase().includes(q) || preview.toLowerCase().includes(q);
      });
    }

    const sorted = [...result];
    if (sortBy === "name") {
      sorted.sort((a, b) => (a.customer?.name || "").localeCompare(b.customer?.name || ""));
    } else if (sortBy === "awaiting_oldest") {
      sorted.sort((a, b) => {
        if (a.awaiting && b.awaiting) return (a.lastInboundAt || "").localeCompare(b.lastInboundAt || "");
        if (a.awaiting) return -1;
        if (b.awaiting) return 1;
        return (b.lastActivityAt || "").localeCompare(a.lastActivityAt || "");
      });
    } else {
      sorted.sort((a, b) => (b.lastActivityAt || "").localeCompare(a.lastActivityAt || ""));
    }
    return sorted;
  }, [conversations, activeFilter, sortBy, search]);

  async function handleToggleStar(customer) {
    if (!customer?.id) return;
    try {
      await base44.entities.Customer.update(customer.id, { is_starred: !customer.is_starred });
      qc.invalidateQueries({ queryKey: ["customers-list"] });
      qc.invalidateQueries({ queryKey: ["customer", customer.id] });
    } catch {
      toast.error("Could not update star");
    }
  }

  const totalUnread = conversations.reduce((acc, c) => acc + c.unreadCount, 0);

  return (
    <div className="flex flex-col h-full">
      {/* Section header */}
      <div className="px-3 pt-3 pb-1 shrink-0">
        <div className="flex items-center justify-between mb-2">
          <p className="text-[10px] font-semibold tracking-widest text-muted-foreground uppercase">
            Customers
          </p>
          {totalUnread > 0 && (
            <span className="bg-orange-500 text-white text-[10px] font-bold px-1.5 py-0.5 rounded-full">
              {totalUnread > 99 ? "99+" : totalUnread}
            </span>
          )}
        </div>

        {/* Search */}
        <div className="relative mb-2">
          <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-muted-foreground" />
          <input
            value={search}
            onChange={e => setSearch(e.target.value)}
            placeholder="Search customers…"
            className="w-full pl-8 pr-3 py-1.5 text-xs rounded-md bg-muted border-0 focus:outline-none focus:ring-1 focus:ring-ring"
          />
        </div>

        {/* Filter chips */}
        <div className="flex gap-1 flex-wrap">
          {FILTERS.map(f => (
            <button
              key={f.id}
              onClick={() => setActiveFilter(f.id)}
              className={cn(
                "text-[10px] px-2 py-0.5 rounded-full font-medium transition-colors border",
                activeFilter === f.id
                  ? "bg-primary text-primary-foreground border-primary"
                  : "bg-transparent text-muted-foreground border-border hover:bg-muted"
              )}
            >
              {f.label}
            </button>
          ))}
        </div>

        {/* Sort */}
        <div className="mt-2">
          <Select value={sortBy} onValueChange={setSortBy}>
            <SelectTrigger className="h-7 text-[11px]">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {SORTS.map(s => (
                <SelectItem key={s.id} value={s.id} className="text-xs">{s.label}</SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      </div>

      {/* Conversation list */}
      <div className="flex-1 overflow-y-auto">
        {isLoading && (
          <p className="text-xs text-muted-foreground px-4 py-3">Loading…</p>
        )}
        {!isLoading && visible.length === 0 && (
          <p className="text-xs text-muted-foreground px-4 py-3">No conversations found.</p>
        )}
        {visible.map(conv => (
          <CustomerRow
            key={conv.customerId}
            conversation={conv}
            isSelected={conv.customerId === selectedCustomerId}
            onClick={() => onSelect(conv)}
            onToggleStar={handleToggleStar}
          />
        ))}
      </div>
    </div>
  );
}