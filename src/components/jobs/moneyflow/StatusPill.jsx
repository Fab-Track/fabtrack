import React from "react";
import { Badge } from "@/components/ui/badge";

const COLORS = {
  Paid: "bg-emerald-100 text-emerald-800",
  Approved: "bg-emerald-100 text-emerald-800",
  Partial: "bg-blue-100 text-blue-800",
  Sent: "bg-blue-100 text-blue-800",
  Unpaid: "bg-yellow-100 text-yellow-800",
  Overdue: "bg-red-100 text-red-800",
  Rejected: "bg-red-100 text-red-800",
  Draft: "bg-muted text-muted-foreground",
};

export default function StatusPill({ status }) {
  return (
    <Badge className={`text-[10px] px-1.5 py-0 font-semibold ${COLORS[status] || "bg-muted text-muted-foreground"}`}>
      {status}
    </Badge>
  );
}