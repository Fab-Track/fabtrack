import React from "react";
import { PhoneIncoming, PhoneOutgoing } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { formatPhoneDisplay } from "@/lib/phoneFormat";
import VoicemailPlayer from "@/components/calls/VoicemailPlayer";
import ChannelChip from "@/components/comms/ChannelChip";
import { format, parseISO, isValid } from "date-fns";

const STATUS_STYLES = {
  ringing: "bg-blue-100 text-blue-700 border-blue-200",
  answered: "bg-green-100 text-green-700 border-green-200",
  missed: "bg-red-100 text-red-700 border-red-200",
  voicemail: "bg-indigo-100 text-indigo-700 border-indigo-200",
  failed: "bg-red-100 text-red-700 border-red-200",
};

function formatDuration(seconds) {
  const total = Math.round(Number(seconds) || 0);
  if (total <= 0) return "";
  const m = Math.floor(total / 60);
  const s = total % 60;
  return `${m}:${String(s).padStart(2, "0")}`;
}

export default function CallLogRow({ log, customerName = null, highlight = false, dense = false }) {
  const outbound = log.direction === "outbound";
  const other = outbound ? log.to_e164 : log.from_e164;
  const line = outbound ? log.from_e164 : log.to_e164;
  const duration = formatDuration(log.duration_seconds);
  // Voicemail recordings land in recording_url (voicemail_url is the legacy field).
  const playbackUrl = log.recording_url || log.voicemail_url || null;

  const when = log.started_at || log.created_date;
  const whenLabel = when && isValid(parseISO(when)) ? format(parseISO(when), "MMM d, h:mm a") : "";

  return (
    <div
      id={`call-${log.id}`}
      className={`flex items-start gap-3 ${dense ? "px-0 py-2.5" : "px-4 py-3"} ${highlight ? "bg-accent/10 ring-1 ring-inset ring-accent/40" : ""}`}
    >
      <div className="mt-0.5 rounded-full p-1.5 shrink-0 bg-amber-100 text-amber-600 dark:bg-amber-500/15 dark:text-amber-400">
        {outbound ? <PhoneOutgoing className="w-3.5 h-3.5" /> : <PhoneIncoming className="w-3.5 h-3.5" />}
      </div>

      <div className="flex-1 min-w-0">
        <div className="flex items-center gap-2 flex-wrap">
          <p className="text-sm font-medium truncate">{customerName || formatPhoneDisplay(other)}</p>
          <ChannelChip channel="Call" />
          <Badge className={`text-[10px] border capitalize ${STATUS_STYLES[log.status] || "bg-muted text-muted-foreground"}`}>
            {log.status}
          </Badge>
        </div>
        {customerName && <p className="text-xs text-muted-foreground">{formatPhoneDisplay(other)}</p>}
        <p className="text-[11px] text-muted-foreground mt-0.5">
          {outbound ? "From" : "To"} {formatPhoneDisplay(line) || "—"}
        </p>
      </div>

      <div className="text-right shrink-0 space-y-0.5">
        <p className="text-xs text-muted-foreground whitespace-nowrap">{whenLabel}</p>
        {log.status === "voicemail" ? (
          <p className="text-xs font-mono">{duration ? `Voicemail · ${duration}` : "Voicemail"}</p>
        ) : duration && <p className="text-xs font-mono">{duration}</p>}
        {playbackUrl && <VoicemailPlayer callLogId={log.id} />}
      </div>
    </div>
  );
}