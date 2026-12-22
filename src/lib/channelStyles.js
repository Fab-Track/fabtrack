import { MessageSquare, Mail, Phone } from "lucide-react";

// One accent per channel, used in every tab and in the left list.
// SMS = sky, Email = violet, Call = amber — deliberately clear of the red/green
// Missed/Answered call-status badges so the two never read as the same signal.
export const CHANNEL_META = {
  SMS: {
    key: "SMS",
    label: "SMS",
    Icon: MessageSquare,
    chip: "bg-sky-100 text-sky-700 border-sky-200 dark:bg-sky-500/15 dark:text-sky-300 dark:border-sky-500/30",
    soft: "bg-sky-100 text-sky-600 dark:bg-sky-500/15 dark:text-sky-400",
    stripe: "border-l-sky-500",
    dot: "bg-sky-500",
  },
  Email: {
    key: "Email",
    label: "Email",
    Icon: Mail,
    chip: "bg-violet-100 text-violet-700 border-violet-200 dark:bg-violet-500/15 dark:text-violet-300 dark:border-violet-500/30",
    soft: "bg-violet-100 text-violet-600 dark:bg-violet-500/15 dark:text-violet-400",
    stripe: "border-l-violet-500",
    dot: "bg-violet-500",
  },
  Call: {
    key: "Call",
    label: "Call",
    Icon: Phone,
    chip: "bg-amber-100 text-amber-700 border-amber-200 dark:bg-amber-500/15 dark:text-amber-300 dark:border-amber-500/30",
    soft: "bg-amber-100 text-amber-600 dark:bg-amber-500/15 dark:text-amber-400",
    stripe: "border-l-amber-500",
    dot: "bg-amber-500",
  },
};

// Channel of a merged timeline item: "SMS" | "Email" | "Call".
// MMS rides the SMS channel, so anything that is not Email reads as SMS.
export function channelKeyOf(item) {
  if (!item) return null;
  if (item.kind === "call") return "Call";
  return item.raw?.channel === "Email" ? "Email" : "SMS";
}