import React from "react";
import { cn } from "@/lib/utils";
import { CHANNEL_META } from "@/lib/channelStyles";

// Small channel label (icon + word) in that channel's accent color.
export default function ChannelChip({ channel, withIcon = true, className }) {
  const meta = CHANNEL_META[channel];
  if (!meta) return null;
  const { Icon, label, chip } = meta;

  return (
    <span
      className={cn(
        "inline-flex items-center gap-1 rounded-full border px-1.5 text-[10px] font-semibold leading-4",
        chip,
        className
      )}
    >
      {withIcon && <Icon className="w-2.5 h-2.5" />}
      {label}
    </span>
  );
}