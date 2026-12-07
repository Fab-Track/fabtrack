import React from "react";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Button } from "@/components/ui/button";
import { Plus, X } from "lucide-react";

const MAX_SAMPLES = 5;

export default function SampleMessagesField({ value = [], onChange }) {
  const update = (index, text) =>
    onChange?.(value.map((m, i) => (i === index ? text : m)));
  const add = () => {
    if (value.length < MAX_SAMPLES) onChange?.([...value, ""]);
  };
  const remove = (index) => onChange?.(value.filter((_, i) => i !== index));

  return (
    <div className="space-y-2">
      <Label className="text-xs">Sample messages</Label>
      <p className="text-[11px] text-muted-foreground">
        Up to {MAX_SAMPLES} examples of what your shop will send. At least two, and include STOP and HELP language.
      </p>
      {value.map((message, index) => (
        <div key={index} className="flex items-start gap-2">
          <Textarea
            rows={2}
            value={message}
            onChange={(e) => update(index, e.target.value)}
            placeholder={
              index === 0
                ? "Hi {{first_name}}, your estimate from High Country Metal Works is ready. Reply STOP to opt out."
                : "Your railing install is scheduled for Tuesday. Reply HELP for help, STOP to opt out."
            }
            className="text-sm min-h-[62px]"
          />
          <Button
            type="button"
            variant="ghost"
            size="icon"
            onClick={() => remove(index)}
            disabled={value.length === 1}
            className="h-8 w-8 shrink-0 text-muted-foreground hover:text-destructive"
            aria-label="Remove sample message"
          >
            <X className="w-3.5 h-3.5" />
          </Button>
        </div>
      ))}
      <Button
        type="button"
        variant="outline"
        size="sm"
        onClick={add}
        disabled={value.length >= MAX_SAMPLES}
        className="gap-1.5 h-8"
      >
        <Plus className="w-3.5 h-3.5" /> Add sample
      </Button>
    </div>
  );
}