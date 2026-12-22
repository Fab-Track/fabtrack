import React, { useMemo, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { base44 } from "@/api/base44Client";
import { MessageSquare, Search, Star } from "lucide-react";
import { cn } from "@/lib/utils";
import { formatDistanceToNowStrict, parseISO, isValid } from "date-fns";
import { formatPhoneDisplay } from "@/lib/phoneFormat";
import { toast } from "sonner";
import { mergeTimeline, countUnread, callPreview } from "@/lib/conversationActivity";
import { CHANNEL_META, channelKeyOf } from "@/lib/channelStyles";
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
  const { customer, lastItem, unreadCount, displayName, isUnknown } = conversation;
  const starred = !!customer?.is_starred;

  // The most recent activity's channel drives both the row icon and the preview prefix.
  const channel = channelKeyOf(lastItem);
  const channelMeta = channel ? CHANNEL_META[channel] : null;
  const Icon = channelMeta?.Icon || MessageSquare;

  // Preview text = the single most recent activity of any type.
  const preview = useMemo(() => {
    if (!lastItem) return "";
    const label = channelKeyOf(lastItem);
    if (lastItem.kind === "call") return `${label} - ${callPreview(lastItem.raw)}`;
    const text = lastItem.raw.body || lastItem.raw.subject || "";
    return `${label} - ${lastItem.direction !== "inbound" ? "You: " : ""}${text}`;
  }, [lastItem]);

  return (
    <div
      onClick={onClick}
      className={cn(
        "w-full flex items-start gap-2.5 px-3 py-2.5 text-left transition-colors hover:bg-muted/60 cursor-pointer",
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
          </div>
          <div className="flex items-center gap-1 shrink-0">
            {lastItem?.at && (
              <span className="text-[10px] text-muted-foreground whitespace-nowrap">{formatTime(lastItem.at)}</span>
            )}
            {unreadCount > 0 && (
              <span className="bg-orange-500 text-white text-[10px] font-bold px-1.5 py-0.5 rounded-full min-w-[18px] text-center">
                {unreadCount > 9 ? "9+" : unreadCount}
              </span>
            )}
            {!isUnknown && (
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
            )}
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

export default function CustomerConversationList({ selectedKey, onSelect, currentUser, myAssignedNumber, onThreadLinked }) {
  const qc = useQueryClient();
  const [search, setSearch] = useState("");
  const [activeFilter, setActiveFilter] = useState("all");
  const [sortBy, setSortBy] = useState("recent");
  const [linkTarget, setLinkTarget] = useState(null);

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

  // Every number on file (customer phone + all directory contacts), so an incoming number that
  // already belongs to a customer resolves to that customer instead of showing as unknown.
  const { data: phoneIndex = [] } = useQuery({
    queryKey: ["contact-phone-index"],
    queryFn: () => base44.entities.ContactPhoneIndex.list("-created_date", 2000),
    staleTime: 60000,
  });

  const customerMap = useMemo(() => {
    const m = {};
    customers.forEach(c => { m[c.id] = c; });
    return m;
  }, [customers]);

  const normalizePhone = (p) => (p || "").replace(/\D/g, "");
  const myPhoneNorm = normalizePhone(myAssignedNumber || "");

  // One row per customer — plus one per unknown number, so a first-time texter or caller is
  // never invisible just because they aren't on file yet.
  const conversations = useMemo(() => {
    const onMyNumber = (from, to) => {
      if (isOwner || !myPhoneNorm) return true;
      return normalizePhone(from) === myPhoneNorm || normalizePhone(to) === myPhoneNorm;
    };

    // A number already saved on a customer (primary or any contact) belongs to that customer.
    const tenDigits = (p) => {
      const d = normalizePhone(p);
      return d.length === 11 && d.startsWith("1") ? d.slice(1) : d;
    };
    const customerForPhone = {};
    const indexName = {};
    phoneIndex.forEach(row => {
      const key = tenDigits(row.phone_e164);
      if (key.length >= 10 && row.customer_id) {
        if (!customerForPhone[key]) customerForPhone[key] = row.customer_id;
        if (row.customer_name) indexName[row.customer_id] = row.customer_name;
      }
    });
    customers.forEach(c => {
      const add = (p) => {
        const key = tenDigits(p);
        if (key.length >= 10 && !customerForPhone[key]) customerForPhone[key] = c.id;
      };
      add(c.phone);
      (c.contacts || []).forEach(ct => add(ct.phone));
    });

    const buckets = {};
    // Email-only traffic carries no phone, so it is bucketed by the counterpart's email address
    // instead — otherwise every phoneless email collapses into one anonymous "Unknown number" row.
    const bucketFor = (customerId, phone, fallbackName, email) => {
      const matchedId = customerId || customerForPhone[tenDigits(phone)] || null;
      const emailKey = String(email || "").trim().toLowerCase();
      const key = matchedId
        ? `customer:${matchedId}`
        : phone ? `phone:${tenDigits(phone)}` : `email:${emailKey}`;
      if (!buckets[key]) {
        buckets[key] = { key, customerId: matchedId, phone: phone || null, email: emailKey || null, msgs: [], calls: [], fallbackName: null };
      }
      if (!buckets[key].phone && phone) buckets[key].phone = phone;
      if (!buckets[key].email && emailKey) buckets[key].email = emailKey;
      if (!buckets[key].fallbackName && fallbackName) buckets[key].fallbackName = fallbackName;
      return buckets[key];
    };

    messages.forEach(msg => {
      if (!onMyNumber(msg.from_phone, msg.to_phone)) return;
      const other = msg.direction === "inbound" ? msg.from_phone : msg.to_phone;
      const otherEmail = msg.direction === "inbound" ? msg.from_email : msg.to_email;
      bucketFor(msg.customer_id, other, msg.customer_name, otherEmail).msgs.push(msg);
    });

    callLogs.forEach(call => {
      if (!onMyNumber(call.from_e164, call.to_e164)) return;
      const other = call.direction === "inbound" ? call.from_e164 : call.to_e164;
      bucketFor(call.customer_id, other, null).calls.push(call);
    });

    return Object.values(buckets).map(b => {
      const { customerId, msgs, calls } = b;
      const timeline = mergeTimeline(msgs, calls);
      const lastItem = timeline[timeline.length - 1] || null;
      const lastInboundAt = [...timeline].reverse().find(i => i.direction === "inbound")?.at || null;
      const displayName = customerMap[customerId]?.name
        || indexName[customerId]
        || b.fallbackName
        || formatPhoneDisplay(b.phone)
        || b.email
        || "Unknown number";

      return {
        key: b.key,
        customerId,
        isUnknown: !customerId,
        phone: b.phone,
        email: b.email,
        displayName,
        customer: customerId ? (customerMap[customerId] || { id: customerId, name: displayName }) : null,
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
  }, [messages, callLogs, customerMap, customers, phoneIndex, isOwner, myPhoneNorm]);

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
        return c.displayName?.toLowerCase().includes(q) || preview.toLowerCase().includes(q);
      });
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