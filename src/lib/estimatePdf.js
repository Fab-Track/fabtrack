import jsPDF from "jspdf";
import { format, parseISO, isValid } from "date-fns";
import { money } from "@/lib/costGroups";

// "yyyy-MM-dd" (or an ISO timestamp) -> "December 30, 2026"; anything unparseable -> "".
const fmtDate = (v) => {
  if (!v) return "";
  const d = parseISO(v);
  return isValid(d) ? format(d, "MMMM d, yyyy") : "";
};

// PDF of the customer estimate. Takes the allow-listed customer doc
// (see buildCustomerDoc) so it can never contain internal costing.
// Mirrors CustomerEstimateDoc: header -> line items -> totals -> payment schedule -> agreement.
// Loads the style photo for the PDF; resolves null when it can't be fetched or decoded.
function loadImage(url) {
  return new Promise((resolve) => {
    if (!url) return resolve(null);
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = url;
  });
}

export async function generateEstimatePDF(d) {
  const doc = new jsPDF({ unit: "mm", format: "letter" });
  const W = 215.9, M = 18, bottom = 262;
  const showLoc = (d.lines || []).some((l) => (l.location || "").trim());
  const descWidth = showLoc ? 76 : 150;
  const colX = { loc: 98, qty: 150, amt: W - M };
  let y = 24;

  const brk = (need) => { if (y + need > bottom) { doc.addPage(); y = 24; } };
  const txt = (t, x, o) => doc.text(String(t), x, y, o);
  const at = (t, x, yy, o) => doc.text(String(t), x, yy, o);

  // Header: business + contact on the left, number and dates on the right.
  doc.setFont("helvetica", "bold"); doc.setFontSize(16);
  at(d.business.name, M, 24);
  doc.setFont("courier", "normal"); doc.setFontSize(10);
  at(d.estimate_number, W - M, 24, { align: "right" });
  doc.setFont("helvetica", "normal"); doc.setFontSize(9); doc.setTextColor(100);
  if (d.business.address) at(d.business.address, M, 29);
  const contact = [d.business.phone, d.business.email].filter(Boolean);
  if (contact.length) at(`Questions? ${contact.join(" · ")}`, M, 33.5);
  const issued = fmtDate(d.estimate_date);
  const validThrough = fmtDate(d.expiration_date);
  if (issued) at(`Date ${issued}`, W - M, 29, { align: "right" });
  const validLine = validThrough ? `Valid through ${validThrough}` : d.valid_days ? `Valid ${d.valid_days} days` : "";
  if (validLine) at(validLine, W - M, 33.5, { align: "right" });
  doc.setTextColor(0);
  y = 40;

  // Style reference photo, when the estimate carries one. An unreadable image never breaks the PDF.
  const styleImg = await loadImage(d.style_photo_url);
  if (styleImg) {
    const scale = Math.min(60 / styleImg.width, 42 / styleImg.height, 1);
    const w = styleImg.width * scale, h = styleImg.height * scale;
    try {
      doc.addImage(styleImg, /\.png(\?|$)/i.test(d.style_photo_url || "") ? "PNG" : "JPEG", M, y, w, h);
      y += h + 2;
      const caption = [d.railing_style, d.railing_lnft != null && d.railing_lnft !== "" ? `${d.railing_lnft} lnft` : ""].filter(Boolean).join(" — ");
      if (caption) {
        doc.setFont("helvetica", "normal"); doc.setFontSize(8); doc.setTextColor(100);
        txt(caption, M); doc.setTextColor(0);
        y += 4;
      }
      y += 4;
    } catch { /* skip a photo the PDF cannot draw */ }
  }

  doc.setFillColor(244, 242, 238); doc.rect(M, y - 4.5, W - M * 2, 7, "F");
  doc.setFont("helvetica", "bold"); doc.setFontSize(8); doc.setTextColor(100);
  txt("DESCRIPTION", M + 2);
  if (showLoc) txt("INSTALL LOCATION", colX.loc);
  txt("QTY", colX.qty, { align: "right" }); txt("AMOUNT", colX.amt, { align: "right" });
  doc.setTextColor(0);
  y += 8;

  (d.lines || []).forEach((l) => {
    const desc = l.description ? doc.splitTextToSize(l.description, descWidth) : [];
    brk(8 + desc.length * 4);
    doc.setFont("helvetica", "bold"); doc.setFontSize(9.5);
    txt(l.name, M + 2);
    doc.setFont("helvetica", "normal"); doc.setFontSize(9);
    if (showLoc) txt(l.location, colX.loc);
    txt(l.qty == null ? "" : `${l.qty} ${l.unit || ""}`.trim(), colX.qty, { align: "right" });
    doc.setFont("helvetica", "bold"); txt(money(l.amount), colX.amt, { align: "right" });
    doc.setFont("helvetica", "normal"); doc.setFontSize(8.5); doc.setTextColor(90);
    desc.forEach((ln) => { y += 4; txt(ln, M + 2); });
    doc.setTextColor(0);
    y += 3;
    doc.setDrawColor(225); doc.line(M, y, W - M, y);
    y += 6;
  });

  const inclusions = (d.inclusions || []).filter((s) => (s || "").trim());
  if (inclusions.length) {
    brk(20);
    doc.setFont("helvetica", "bold"); doc.setFontSize(8); doc.setTextColor(100);
    txt("INCLUDED", M);
    doc.setTextColor(0); y += 6;
    doc.setFont("helvetica", "normal"); doc.setFontSize(9);
    inclusions.forEach((s) => {
      brk(6);
      txt(`•  ${s}`, M + 2);
      y += 4.5;
    });
    y += 2;
  }

  const row = (label, val, bold, size = 10) => {
    doc.setFont("helvetica", bold ? "bold" : "normal"); doc.setFontSize(size);
    txt(label, 120); txt(val, colX.amt, { align: "right" }); y += size > 10 ? 8 : 6;
  };

  brk(40); y += 2;
  row("Subtotal", money(d.subtotal));
  row("Total", money(d.total), true, 13);

  brk(30); y += 2;
  doc.setFont("helvetica", "bold"); doc.setFontSize(8); doc.setTextColor(100);
  txt("PAYMENT SCHEDULE", 120);
  doc.setTextColor(0); y += 6;
  row(`${d.deposit_pct}% deposit to schedule`, money(d.deposit));
  row(`Balance on completion · ${d.terms}`, money(d.balance));

  y += 6; brk(40);
  doc.setFont("helvetica", "bold"); doc.setFontSize(10); txt("Project Agreement", M); y += 5;
  doc.setFont("helvetica", "normal"); doc.setFontSize(9);
  doc.splitTextToSize(`By signing, you accept this estimate and the ${d.business.name} Project Agreement, including the ${d.deposit_pct}% deposit required to schedule your project.`, W - M * 2)
    .forEach((ln) => { txt(ln, M); y += 4.5; });
  y += 4;
  if (d.signed) {
    const drawn = d.signed.signature?.startsWith("svg:");
    doc.setFont("helvetica", "bold");
    txt(`Signed by ${d.signed.printed_name}${drawn ? "" : ` (${d.signed.signature})`}`, M); y += 5;
    doc.setFont("helvetica", "normal");
    txt(`Signed ${format(parseISO(d.signed.approved_at), "MMMM d, yyyy")}`, M);
  } else {
    doc.setDrawColor(150);
    doc.line(M, y + 8, M + 80, y + 8); doc.line(M + 100, y + 8, W - M, y + 8);
    doc.setFontSize(8); doc.setTextColor(100);
    y += 12; txt("Printed name", M); txt("Signature", M + 100);
  }

  doc.save(`${d.estimate_number || "estimate"}.pdf`);
}