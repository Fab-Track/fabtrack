import React from "react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import SampleMessagesField from "@/components/settings/texting/SampleMessagesField";

export default function MessagingProgramCard({ form, set, samples, setSamples }) {
  return (
    <Card>
      <CardHeader className="pb-3">
        <CardTitle className="text-sm font-semibold">Messaging program</CardTitle>
      </CardHeader>
      <CardContent className="space-y-4">
        <div>
          <Label className="text-xs">Use-case description</Label>
          <Textarea
            rows={3}
            value={form.use_case}
            onChange={(e) => set("use_case", e.target.value)}
            placeholder="Estimate-ready notifications, job status updates, ready-for-install notices, invoice and payment links, and two-way replies from customers."
            className="text-sm"
            required
          />
          <p className="text-[11px] text-muted-foreground mt-1">
            What your shop texts customers about. Shown to carriers during review.
          </p>
        </div>

        <SampleMessagesField value={samples} onChange={setSamples} />

        <div>
          <Label className="text-xs">Customer opt-in description</Label>
          <Textarea
            rows={3}
            value={form.optin_description}
            onChange={(e) => set("optin_description", e.target.value)}
            placeholder="Customers check the texting consent box on our website quote form and confirm verbally when booking. Every message includes Reply STOP to opt out."
            className="text-sm"
            required
          />
          <p className="text-[11px] text-muted-foreground mt-1">
            It must describe how THEIR customers consent to receive texts from your shop.
          </p>
        </div>
      </CardContent>
    </Card>
  );
}