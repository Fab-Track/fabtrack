import React from "react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";

const STATUSES = [
  {
    key: "not_started",
    label: "Not started",
    dot: "bg-muted-foreground/40",
    description: "Complete the form and submit your shop for review.",
  },
  {
    key: "pending_review",
    label: "In review",
    dot: "bg-amber-500",
    description: "Carriers are reviewing your brand and campaign. Usually 1 to 3 business days.",
  },
  {
    key: "active",
    label: "Active",
    dot: "bg-green-500",
    description: "Approved. Automated texts and two-way replies are live.",
  },
  {
    key: "suspended",
    label: "Suspended",
    dot: "bg-red-500",
    description: "Sending is blocked until the issue raised by your provider is fixed.",
  },
];

export default function TextingStatusCard({ status = "not_started" }) {
  return (
    <Card>
      <CardHeader className="pb-3">
        <CardTitle className="text-sm font-semibold">Registration status</CardTitle>
      </CardHeader>
      <CardContent className="space-y-2">
        {STATUSES.map((s) => {
          const current = s.key === status;
          return (
            <div
              key={s.key}
              className={cn(
                "rounded-lg border p-2.5",
                current ? "border-primary/30 bg-muted/60" : "border-transparent"
              )}
            >
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <span className={cn("w-2 h-2 rounded-full", s.dot)} />
                  <span className={cn("text-xs font-semibold", !current && "text-muted-foreground")}>
                    {s.label}
                  </span>
                </div>
                {current && <Badge variant="outline" className="text-[10px] px-1.5 py-0">Current</Badge>}
              </div>
              <p className="text-[11px] text-muted-foreground mt-1 leading-snug pl-4">{s.description}</p>
            </div>
          );
        })}
      </CardContent>
    </Card>
  );
}