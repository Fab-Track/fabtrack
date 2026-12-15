import React, { useRef, useState } from "react";
import { Play, Pause, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { base44 } from "@/api/base44Client";

// Plays one call's recording. The link is fetched fresh on every play because Telnyx's
// download URLs expire after 10 minutes.
export default function VoicemailPlayer({ callLogId }) {
  const audioRef = useRef(null);
  const [state, setState] = useState("idle"); // idle | loading | playing

  async function toggle() {
    const audio = audioRef.current;
    if (state === "playing") {
      audio.pause();
      setState("idle");
      return;
    }
    try {
      setState("loading");
      const res = await base44.functions.invoke("getVoicemailUrl", { call_log_id: callLogId });
      const url = res?.data?.url;
      if (!url) throw new Error(res?.data?.error || "Recording is not available");
      audio.src = url;
      await audio.play();
      setState("playing");
    } catch (err) {
      setState("idle");
      toast.error(err?.message || "Could not play this recording");
    }
  }

  return (
    <span className="inline-flex items-center">
      <button
        type="button"
        onClick={toggle}
        className="inline-flex items-center gap-1 text-xs text-accent hover:underline"
      >
        {state === "loading"
          ? <Loader2 className="w-3 h-3 animate-spin" />
          : state === "playing" ? <Pause className="w-3 h-3" /> : <Play className="w-3 h-3" />}
        {state === "playing" ? "Pause" : "Play"}
      </button>
      <audio ref={audioRef} preload="none" onEnded={() => setState("idle")} className="hidden" />
    </span>
  );
}