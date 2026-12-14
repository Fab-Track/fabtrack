import React, { useMemo } from "react";
import { Phone } from "lucide-react";
import CallLogRow from "@/components/calls/CallLogRow";

// Calls tab: this customer's call history, oldest first.
export default function CallThreadView({ callLogs = [] }) {
  const sorted = useMemo(
    () => [...callLogs].sort((a, b) =>
      ((a.started_at || a.created_date) || "").localeCompare((b.started_at || b.created_date) || "")
    ),
    [callLogs]
  );

  if (sorted.length === 0) {
    return (
      <div className="flex flex-col items-center justify-center py-16 text-center text-muted-foreground">
        <Phone className="w-8 h-8 mb-2 opacity-30" />
        <p className="text-sm">No call history yet.</p>
      </div>
    );
  }

  return (
    <div className="h-full overflow-y-auto divide-y">
      {sorted.map(log => <CallLogRow key={log.id} log={log} />)}
    </div>
  );
}