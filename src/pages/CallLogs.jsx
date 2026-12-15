import React, { useEffect, useRef } from "react";
import CallLogList from "@/components/calls/CallLogList";
import Dialer from "@/components/calls/Dialer";
import { Button } from "@/components/ui/button";
import { Phone } from "lucide-react";

export default function CallLogs() {
  const dialerRef = useRef(null);
  // A voicemail notification links here with ?call=<id>, so scroll that row into view.
  const highlightId = new URLSearchParams(window.location.search).get("call");

  useEffect(() => {
    if (!highlightId) return;
    const timer = setTimeout(() => {
      document.getElementById(`call-${highlightId}`)?.scrollIntoView({ behavior: "smooth", block: "center" });
    }, 1200);
    return () => clearTimeout(timer);
  }, [highlightId]);

  function focusDialer() {
    dialerRef.current?.scrollIntoView({ behavior: "smooth", block: "center" });
    dialerRef.current?.focus?.();
  }

  return (
    <div className="p-4 md:p-6 max-w-[1000px] mx-auto">
      <div className="mb-5 flex items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Call Logs</h1>
          <p className="text-sm text-muted-foreground">Inbound and outbound calls for the shop, newest first</p>
        </div>
        <Button size="sm" className="gap-1.5 shrink-0" onClick={focusDialer}>
          <Phone className="w-3.5 h-3.5" /> Dialer
        </Button>
      </div>

      <Dialer inputRef={dialerRef} className="mb-4" />

      <div className="bg-card border rounded-xl overflow-hidden">
        <CallLogList limit={200} highlightId={highlightId} />
      </div>
    </div>
  );
}