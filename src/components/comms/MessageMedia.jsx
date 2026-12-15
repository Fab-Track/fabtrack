import React, { useEffect, useState } from "react";
import { createFileSignedUrl } from "@/lib/fileSignedUrl";
import { FileText, Loader2 } from "lucide-react";

// Private uploads are stored as a file URI, not a URL: sign it before showing it.
function useResolvedUrl(url) {
  const isHttp = /^https?:\/\//i.test(url || "");
  const [src, setSrc] = useState(isHttp ? url : null);

  useEffect(() => {
    if (!url) return;
    if (isHttp) { setSrc(url); return; }
    let alive = true;
    createFileSignedUrl(url, 3600)
      .then((res) => { if (alive) setSrc(res?.signed_url || null); })
      .catch(() => { if (alive) setSrc(null); });
    return () => { alive = false; };
  }, [url, isHttp]);

  return src;
}

function MediaItem({ att, compact }) {
  const src = useResolvedUrl(att.url);
  const name = att.name || "Attachment";
  const type = att.type || "";
  const isImage = type.startsWith("image/") || /\.(jpg|jpeg|png|gif|webp|heic)$/i.test(name);
  const isVideo = type.startsWith("video/") || /\.(mp4|mov|m4v|webm|3gp|3gpp)$/i.test(name);

  if (!src) {
    return (
      <div className="flex items-center gap-1.5 px-2 py-1.5 rounded-lg border bg-muted text-xs text-muted-foreground">
        <Loader2 className="w-3 h-3 animate-spin" /> Loading…
      </div>
    );
  }

  if (isImage) {
    return (
      <a href={src} target="_blank" rel="noreferrer" className="block">
        <img
          src={src}
          alt={name}
          className={compact
            ? "w-16 h-16 rounded object-cover border"
            : "max-h-56 max-w-[240px] rounded-lg border object-cover"}
        />
      </a>
    );
  }

  if (isVideo) {
    return (
      <video
        src={src}
        controls
        preload="metadata"
        className={compact ? "w-24 rounded border" : "max-h-56 max-w-[280px] rounded-lg border"}
      />
    );
  }

  return (
    <a
      href={src}
      target="_blank"
      rel="noreferrer"
      className="flex items-center gap-1.5 px-2 py-1.5 rounded-lg border bg-muted text-xs hover:underline"
    >
      <FileText className="w-3.5 h-3.5 shrink-0" />
      <span className="truncate max-w-[180px]">{name}</span>
    </a>
  );
}

// Renders the photos, videos and files attached to a message (inbound or outbound).
export default function MessageMedia({ attachments = [], compact = false }) {
  const items = (attachments || []).filter((a) => a?.url);
  if (!items.length) return null;

  return (
    <div className={`flex flex-wrap gap-1.5 ${compact ? "" : "mb-1"}`}>
      {items.map((att, i) => (
        <MediaItem key={att.url || i} att={att} compact={compact} />
      ))}
    </div>
  );
}