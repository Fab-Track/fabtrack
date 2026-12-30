import React from "react";

// The estimate's style reference photo, carried in from the railing calculator.
// Shared by the customer view, the public share page and (as data) the PDF.
export default function StylePhoto({ doc }) {
  if (!doc?.style_photo_url) return null;
  const lnft = doc.railing_lnft != null && doc.railing_lnft !== "" ? `${doc.railing_lnft} lnft` : "";
  const caption = [doc.railing_style, lnft].filter(Boolean).join(" — ");
  return (
    <div className="mt-4">
      <img
        src={doc.style_photo_url}
        alt={doc.railing_style || "Style reference"}
        className="max-h-56 rounded-lg border object-cover"
      />
      {caption && <p className="text-xs text-muted-foreground mt-1">{caption}</p>}
    </div>
  );
}