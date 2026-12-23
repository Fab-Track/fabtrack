import React, { useMemo, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { base44 } from "@/api/base44Client";
import { MessageSquare, Search, Star } from "lucide-react";
import ConversationTriageButtons from "@/components/messaging/ConversationTriageButtons";
import { cn } from "@/lib/utils";
import { formatDistanceToNowStrict, parseISO, isValid } from "date-fns";
import { formatPhoneDisplay } from "@/lib/phoneFormat";
import { toast } from "sonner";
import { CHANNEL_META } from "@/lib/channelStyles";
import LinkCustomerDialog from "@/components/messaging/LinkCustomerDialog";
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
  { id: "archived", label: "Archived" },
  { id: "spam", label: "Spam" },
];

// Audience segments — customer threads front and center, unknowns in their own triage bucket.
const SEGMENTS = [
  { id: "customers", label: "Customers" },
  { id: "unmatched", label: "Unmatched" },
  { id: "all", label: "All" },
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

function CustomerRow({ conversation, isSelected, onClick, onToggleStar, onLink }) {
  const { displayName, isUnknown, unreadCount } = conversation;
  const starred = !!conversation.starred;

  // The thread's stored newest channel drives both the row icon and the preview prefix.
  const channelMeta = conversation.channel ? CHANNEL_META[conversation.channel] : null;
  const Icon = channelMeta?.Icon || MessageSquare;

  const preview = useMemo(() => {
    const text = conversation.preview || "";
    if (!text) return "";
    const label = channelMeta?.label || "Message";
    const you = conversation.direction === "outbound" ? "You: " : "";
    return `${label} - ${you}${text}`;
  }, [conversation.preview, conversation.direction, channelMeta]);

  return (
    <div
      onClick={onClick}
      className={cn(
        "group w-full flex items-start gap-2.5 px-3 py-2.5 text-left transition-colors hover:bg-muted/60 cursor-pointer",
        isSelected && "bg-primary/10 border-r-2 border-primary"
      )}
    >
      {/* Channel icon of the most recent activity, in that channel's accent color */}
      <div
        className={cn("shrink-0 mt-0.5 rounded p-1", channelMeta?.soft || "bg-muted text-muted-foreground")}
        title={channelMeta?.label}
      >
        <Icon className="w-3 h-3" />
      </div>

      <div className="flex-1 min-w-0">
        <div className="flex items-center justify-between gap-1">
          <div className="flex items-center gap-1.5 min-w-0">
            <span className={cn(
              "text-xs font-medium truncate",
              unreadCount > 0 ? "font-semibold text-foreground" : "text-foreground/80",
              isSelected && "text-foreground"
            )}>
              {displayName}
            </span>
            {isUnknown && (conversation.phone || conversation.email) && (
              <button
                onClick={(e) => { e.stopPropagation(); onLink(); }}
                className="shrink-0 text-[10px] font-semibold text-primary border border-primary/40 rounded px-1.5 py-0.5 hover:bg-primary/10"
              >
                Add Customer
              </button>
            )}
            {conversation.bulkHint && (
              <span
                className="shrink-0 text-[9px] font-semibold uppercase tracking-wide text-amber-700 bg-amber-100 rounded px-1 py-px"
                title={conversation.bulkHintReason || "Bulk email"}
              >
                Bulk
              </span>
            )}
          </div>
          <div className="flex items-center gap-1 shrink-0">
            {conversation.lastActivityAt && (
              <span className="text-[10px] text-muted-foreground whitespace-nowrap">
                {formatTime(conversation.lastActivityAt)}
              </span>
            )}
            {unreadCount > 0 && (
              <span className="bg-orange-500 text-white text-[10px] font-bold px-1.5 py-0.5 rounded-full min-w-[18px] text-center">
                {unreadCount > 9 ? "9+" : unreadCount}
              </span>
            )}
            <ConversationTriageButtons
              conversationId={conversation.conversationId}
              status={conversation.status}
              className="opacity-100 md:opacity-0 md:group-hover:opacity-100 transition-opacity"
            />
            {!isUnknown && (
              <button
                onClick={(e) => { e.stopPropagation(); onToggleStar(conversation); }}
                title={starred ? "Remove star" : "Star this conversation"}
                className={cn(
                  "p-0.5 rounded transition-colors",
                  starred ? "text-amber-500" : "text-muted-foreground/40 hover:text-amber-500"
                )}
              >
                <Star className={cn("w-3.5 h-3.5", starred && "fill-amber-500")} />
              </button>
            )}
          </div>
        </div>

        {/* Most recent activity preview */}
        {preview && (
          <p className="text-[11px] text-muted-foreground truncate mt-0.5">{preview}</p>
        )}

        {/* Job tag */}
        {conversation.jobNumber && (
          <span className="inline-block mt-0.5 text-[10px] px-1.5 py-0.5 rounded-full bg-blue-100 text-blue-700 font-medium truncate max-w-full">
            {conversation.jobNumber}
          </span>
        )}
      </div>
    </div>
  );
}

export default function CustomerConversationList({ selectedKey, onSelect, currentUser, myAssignedNumber, onThreadLinked }) {
  const qc = useQueryClient();
  const [search, setSearch] = useState("");
  const [activeFilter, setActiveFilter] = useState("all");
  const [segment, setSegment] = useState("customers");
  const [sortBy, setSortBy] = useState("recent");
  const [jobFilter, setJobFilter] = useState("all");
  const [linkTarget, setLinkTarget] = useState(null);

  const isOwner = ["admin", "owner"].includes(currentUser?.role?.toLowerCase() || "");

  // The left list reads the canonical Conversation rows directly — no grouping or recompute
  // across CommMessage/CallLog on load. The server sorts on last_activity_at.
  const { data: conversationRows = [], isLoading } = useQuery({
    queryKey: ["conversations"],
    queryFn: () => base44.entities.Conversation.filter({}, { sort: "-last_activity_at", limit: 500 }),
    select: (page) => (Array.isArray(page) ? page : page?.items || []),
    refetchInterval: 15000,
  });

  const { data: customers = [] } = useQuery({
    queryKey: ["customers-list"],
    queryFn: () => base44.entities.Customer.list("name", 500),
    staleTime: 60000,
  });

  // A staff member assigned one shop number only sees that number's threads (plus email-only
  // threads, which carry no shop number).
  const { data: phoneNumbers = [] } = useQuery({
    queryKey: ["twilio-phone-numbers"],
    queryFn: () => base44.entities.TwilioPhoneNumber.list("-is_main", 100),
    staleTime: 60000,
  });

  const customerMap = useMemo(() => {
    const m = {};
    customers.forEach(c => { m[c.id] = c; });
    return m;
  }, [customers]);

  const myNumberId = useMemo(() => {
    const digits = (p) => (p || "").replace(/\D/g, "");
    const mine = digits(myAssignedNumber);
    if (!mine) return null;
    return phoneNumbers.find(p => digits(p.phone_number) === mine)?.id || null;
  }, [phoneNumbers, myAssignedNumber]);

  const conversations = useMemo(() => {
    return conversationRows
      .filter(conv => {
        if (isOwner || !myNumberId) return true;
        return !conv.phone_number_id || conv.phone_number_id === myNumberId;
      })
      .map(conv => {
        const customer = conv.customer_id
          ? (customerMap[conv.customer_id] || { id: conv.customer_id, name: conv.contact_name || "Customer" })
          : null;
        const identity = conv.contact_identity || "";
        const phone = conv.contact_phone_e164 || (identity && !identity.includes("@") ? identity : null);
        const email = identity.includes("@") ? identity : null;
        const displayName = customer?.name
          || conv.contact_name
          || formatPhoneDisplay(phone)
          || email
          || "Unknown number";

        return {
          key: conv.id,
          conversationId: conv.id,
          customerId: conv.customer_id || null,
          customer,
          isUnknown: !conv.customer_id,
          phone,
          email,
          displayName,
          jobId: conv.job_id || null,
          jobNumber: conv.job_number || null,
          jobName: conv.job_name || null,
          channel: conv.last_activity_channel || null,
          preview: conv.last_activity_preview || "",
          direction: conv.last_activity_direction || null,
          lastActivityAt: conv.last_activity_at || null,
          lastInboundAt: conv.last_activity_direction === "inbound" ? (conv.last_activity_at || null) : null,
          unreadCount: Number(conv.unread_count) || 0,
          awaiting: conv.last_activity_direction === "inbound",
          hasCalls: !!conv.has_calls,
          hasSMS: !!conv.has_sms,
          hasEmail: !!conv.has_email,
          starred: !!conv.is_starred,
          status: conv.status || "open",
          bulkHint: !!conv.bulk_hint,
          bulkHintReason: conv.bulk_hint_reason || "",
        };
      });
  }, [conversationRows, customerMap, isOwner, myNumberId]);

  // The jobs that actually appear on threads, so the filter only offers real choices.
  const jobOptions = useMemo(() => {
    const map = new Map();
    conversations.forEach((c) => {
      if (!c.jobId) return;
      const label = c.jobNumber
        ? `${c.jobNumber}${c.jobName ? ` — ${c.jobName}` : ""}`
        : (c.jobName || "Job");
      map.set(c.jobId, label);
    });
    return [...map.entries()].map(([id, label]) => ({ id, label }))
      .sort((a, b) => a.label.localeCompare(b.label));
  }, [conversations]);

  // The status view: the default views show open threads only; Archived and Spam are their own
  // reversible buckets. A thread is never deleted, only moved.
  const statusFilter = activeFilter === "archived" ? "archived" : activeFilter === "spam" ? "spam" : "open";

  // New unknowns, so they are visible without living in the customer list.
  const unmatchedCount = conversations.filter(
    (c) => !c.customerId && (c.status || "open") === "open",
  ).length;

  // Filters only narrow WHICH conversations appear; they never change the sort.
  const visible = useMemo(() => {
    let result = conversations.filter(c => (c.status || "open") === statusFilter);

    if (segment === "customers") result = result.filter(c => !!c.customerId);
    else if (segment === "unmatched") result = result.filter(c => !c.customerId);

    // Channel chips work inside the open view; Archived/Spam are status views of their own.
    if (statusFilter === "open") {
      if (activeFilter === "calls") result = result.filter(c => c.hasCalls);
      else if (activeFilter === "SMS") result = result.filter(c => c.hasSMS);
      else if (activeFilter === "Email") result = result.filter(c => c.hasEmail);
      else if (activeFilter === "unread") result = result.filter(c => c.unreadCount > 0);
      else if (activeFilter === "awaiting") result = result.filter(c => c.awaiting);
      else if (activeFilter === "starred") result = result.filter(c => c.starred);
    }

    if (jobFilter !== "all") result = result.filter(c => c.jobId === jobFilter);

    if (search.trim()) {
      const q = search.toLowerCase();
      result = result.filter(c =>
        c.displayName?.toLowerCase().includes(q) || (c.preview || "").toLowerCase().includes(q)
      );
    }

    const sorted = [...result];
    if (sortBy === "name") {
      sorted.sort((a, b) => (a.displayName || "").localeCompare(b.displayName || ""));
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
  }, [conversations, activeFilter, sortBy, search, jobFilter, segment, statusFilter]);

  async function handleToggleStar(conversation) {
    if (!conversation?.conversationId) return;
    try {
      // Guarded endpoint: the entity itself is service-role write only.
      await base44.functions.invoke("toggleConversationStar", { conversation_id: conversation.conversationId });
      qc.invalidateQueries({ queryKey: ["conversations"] });
    } catch {
      toast.error("Could not update star");
    }
  }

  return (
    <div className="flex flex-col h-full">
      {/* Section header */}
      <div className="px-3 pt-3 pb-1 shrink-0">
        {/* Audience segment — customer threads front and center, unknowns in their own bucket */}
        <div className="grid grid-cols-3 gap-0.5 p-0.5 rounded-lg bg-muted mb-2">
          {SEGMENTS.map(s => (
            <button
              key={s.id}
              onClick={() => setSegment(s.id)}
              className={cn(
                "flex items-center justify-center gap-1 rounded-md px-1 py-1 text-[11px] font-medium transition-colors",
                segment === s.id
                  ? "bg-card text-foreground shadow-sm"
                  : "text-muted-foreground hover:text-foreground"
              )}
            >
              {s.label}
              {s.id === "unmatched" && unmatchedCount > 0 && (
                <span className={cn(
                  "text-[9px] font-bold px-1 rounded-full",
                  segment === s.id ? "bg-orange-500 text-white" : "bg-muted-foreground/20 text-muted-foreground"
                )}>
                  {unmatchedCount > 99 ? "99+" : unmatchedCount}
                </span>
              )}
            </button>
          ))}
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

        {/* Job filter */}
        {jobOptions.length > 0 && (
          <div className="mt-1.5">
            <Select value={jobFilter} onValueChange={setJobFilter}>
              <SelectTrigger className="h-7 text-[11px]">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all" className="text-xs">All jobs</SelectItem>
                {jobOptions.map(j => (
                  <SelectItem key={j.id} value={j.id} className="text-xs">{j.label}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        )}
      </div>

      {/* Conversation list */}
      <div className="flex-1 overflow-y-auto">
        {isLoading && (
          <p className="text-xs text-muted-foreground px-4 py-3">Loading…</p>
        )}
        {!isLoading && visible.length === 0 && (
          <p className="text-xs text-muted-foreground px-4 py-3">No conversations in this view.</p>
        )}
        {visible.map(conv => (
          <CustomerRow
            key={conv.key}
            conversation={conv}
            isSelected={conv.key === selectedKey}
            onClick={() => onSelect(conv)}
            onToggleStar={handleToggleStar}
            onLink={() => setLinkTarget(conv)}
          />
        ))}
      </div>

      <LinkCustomerDialog
        key={linkTarget?.key || "none"}
        open={!!linkTarget}
        onClose={() => setLinkTarget(null)}
        phone={linkTarget?.phone}
        email={linkTarget?.email}
        onLinked={onThreadLinked}
      />
    </div>
  );
}