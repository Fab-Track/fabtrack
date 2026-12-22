import React, { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { base44 } from "@/api/base44Client";
import { Link } from "react-router-dom";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Briefcase, Check, ChevronDown, Loader2, Pencil } from "lucide-react";
import { toast } from "sonner";
import { cn } from "@/lib/utils";

const JOB_PILL = "inline-flex items-center gap-1.5 h-7 px-2.5 rounded-full text-xs font-medium border transition-colors";

// The thread's primary job: a pill linking to the job record, with a picker to set, change
// or clear it. Writes go through the guarded linkConversationJob endpoint (the Conversation
// entity denies client writes), which also stamps the job on the thread's messages and calls.
export default function ThreadJobLink({ conversationId, customerId }) {
  const qc = useQueryClient();
  const [open, setOpen] = useState(false);
  const [saving, setSaving] = useState(false);

  const { data: conversation } = useQuery({
    queryKey: ["conversation-row", conversationId],
    queryFn: () => base44.entities.Conversation.get(conversationId),
    enabled: !!conversationId,
  });

  const { data: jobs = [] } = useQuery({
    queryKey: ["customer-jobs", customerId],
    queryFn: () => base44.entities.Job.filter({ customer_id: customerId }, "-created_date", 100),
    select: (page) => (Array.isArray(page) ? page : page?.items || []).filter(j => !j.is_archived),
    enabled: !!customerId && open,
  });

  if (!conversationId || !customerId) return null;

  const jobId = conversation?.job_id || null;
  const jobLabel = conversation?.job_number
    ? `${conversation.job_number}${conversation.job_name ? ` — ${conversation.job_name}` : ""}`
    : conversation?.job_name || "Job";

  async function linkJob(job) {
    setSaving(true);
    try {
      const res = await base44.functions.invoke("linkConversationJob", {
        conversation_id: conversationId,
        job_id: job?.id || null,
      });
      if (res.data?.ok === false) throw new Error(res.data.error);
      qc.invalidateQueries({ queryKey: ["conversation-row", conversationId] });
      qc.invalidateQueries({ queryKey: ["conversations"] });
      qc.invalidateQueries({ queryKey: ["commMessages"] });
      qc.invalidateQueries({ queryKey: ["callLogs"] });
      toast.success(job ? `Linked to ${job.job_number || job.job_name}` : "Job unlinked");
      setOpen(false);
    } catch (err) {
      toast.error(err.response?.data?.error || err.message || "Could not update job link");
    } finally {
      setSaving(false);
    }
  }

  const picker = (
    <PopoverContent align="end" className="w-72 p-1">
      <p className="px-2 py-1.5 text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">
        Link this thread to a job
      </p>
      <div className="max-h-64 overflow-y-auto">
        {jobs.length === 0 && (
          <p className="px-2 py-2 text-xs text-muted-foreground">
            This customer has no open jobs.
          </p>
        )}
        {jobs.map(job => (
          <button
            key={job.id}
            onClick={() => linkJob(job)}
            disabled={saving}
            className="w-full flex items-center gap-2 px-2 py-1.5 rounded text-left hover:bg-muted disabled:opacity-50"
          >
            <Check className={cn("w-3 h-3 shrink-0", job.id === jobId ? "text-primary" : "text-transparent")} />
            <span className="min-w-0">
              <span className="block text-xs font-medium truncate">{job.job_number || "Job"}</span>
              <span className="block text-[11px] text-muted-foreground truncate">{job.job_name}</span>
            </span>
          </button>
        ))}
      </div>
      {jobId && (
        <button
          onClick={() => linkJob(null)}
          disabled={saving}
          className="w-full mt-1 px-2 py-1.5 rounded text-left text-xs text-muted-foreground hover:bg-muted border-t disabled:opacity-50"
        >
          Remove job link
        </button>
      )}
      {saving && (
        <p className="flex items-center gap-1.5 px-2 py-1.5 text-[11px] text-muted-foreground">
          <Loader2 className="w-3 h-3 animate-spin" /> Updating…
        </p>
      )}
    </PopoverContent>
  );

  if (!jobId) {
    return (
      <Popover open={open} onOpenChange={setOpen}>
        <PopoverTrigger asChild>
          <button className={cn(JOB_PILL, "border-dashed border-border text-muted-foreground hover:text-foreground hover:bg-muted")}>
            <Briefcase className="w-3 h-3" />
            No job linked
            <ChevronDown className="w-3 h-3 opacity-60" />
          </button>
        </PopoverTrigger>
        {picker}
      </Popover>
    );
  }

  return (
    <div className="flex items-center gap-1">
      <Link
        to={`/jobs/${jobId}`}
        title="Open the job"
        className={cn(JOB_PILL, "border-blue-200 bg-blue-50 text-blue-700 hover:bg-blue-100 max-w-[240px]")}
      >
        <Briefcase className="w-3 h-3 shrink-0" />
        <span className="truncate">{jobLabel}</span>
      </Link>
      <Popover open={open} onOpenChange={setOpen}>
        <PopoverTrigger asChild>
          <button
            title="Change linked job"
            className="h-7 w-6 inline-flex items-center justify-center rounded-full text-muted-foreground hover:text-foreground hover:bg-muted"
          >
            <Pencil className="w-3 h-3" />
          </button>
        </PopoverTrigger>
        {picker}
      </Popover>
    </div>
  );
}