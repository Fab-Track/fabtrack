import React, { useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import { base44 } from "@/api/base44Client";
import { useOrgId } from "@/lib/orgContext";
import { Skeleton } from "@/components/ui/skeleton";
import CallLogRow from "./CallLogRow";

/**
 * Read-only call log list, newest first. RLS scopes reads to the org and
 * blocks writes, so nothing here mutates records.
 */
export default function CallLogList({ customerId = null, jobId = null, limit = 100, highlightId = null }) {
  const orgId = useOrgId();

  const { data: logs = [], isLoading } = useQuery({
    queryKey: ["callLogs", orgId, customerId, jobId],
    queryFn: async () => {
      const query = {};
      if (orgId) query.organization_id = orgId;
      if (customerId) query.customer_id = customerId;
      if (jobId) query.job_id = jobId;
      const page = await base44.entities.CallLog.filter(query, { sort: "-started_at", limit });
      return page.items || [];
    },
    refetchInterval: 15000,
  });

  const { data: customers = [] } = useQuery({
    queryKey: ["customers-list"],
    queryFn: () => base44.entities.Customer.list("name", 500),
    staleTime: 60000,
  });

  const nameById = useMemo(() => {
    const map = {};
    customers.forEach((c) => { map[c.id] = c.name; });
    return map;
  }, [customers]);

  if (isLoading) {
    return (
      <div className="p-4 space-y-2">
        <Skeleton className="h-12 w-full" />
        <Skeleton className="h-12 w-full" />
      </div>
    );
  }

  if (!logs.length) {
    return <p className="text-sm text-muted-foreground text-center py-10">No calls yet.</p>;
  }

  return (
    <div className="divide-y">
      {logs.map((log) => (
        <CallLogRow
          key={log.id}
          log={log}
          customerName={nameById[log.customer_id] || null}
          highlight={log.id === highlightId}
        />
      ))}
    </div>
  );
}