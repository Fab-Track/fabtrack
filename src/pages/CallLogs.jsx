import React from "react";
import CallLogList from "@/components/calls/CallLogList";

export default function CallLogs() {
  return (
    <div className="p-4 md:p-6 max-w-[1000px] mx-auto">
      <div className="mb-5">
        <h1 className="text-2xl font-bold tracking-tight">Call Logs</h1>
        <p className="text-sm text-muted-foreground">Inbound and outbound calls for the shop, newest first</p>
      </div>

      <div className="bg-card border rounded-xl overflow-hidden">
        <CallLogList limit={200} />
      </div>
    </div>
  );
}