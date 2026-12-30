// The customer-facing "Included" list. One rule for the customer view, the share page,
// the PDF and the internal editor: a stored override wins, otherwise it is derived from
// the customer-visible line items.
export const SCOPE_LABELS = {
  materials: "Materials",
  powder_coat: "Powder-coat finish",
  fabrication: "Fabrication",
  install: "Professional installation",
  delivery: "Delivery",
};

const n = (v) => Number(v) || 0;

// Works on a full estimate line or on the allow-listed share-page row, which carries
// presence flags instead of the internal cost amounts.
function lineScope(l) {
  const bd = l.cost_breakdown || {};
  return {
    modeled: !!l.cost_breakdown || l.has_cost_model === true,
    materials: (l.components || []).length > 0 || n(bd.materials) > 0 || l.has_materials === true,
    powder_coat: n(bd.powder_coat) > 0 || l.has_powder_coat === true,
    fabrication: n(bd.fabrication) > 0 || n(l.hours_override?.fabrication) > 0 || l.has_fabrication === true,
    install: n(l.install_hours) > 0 || n(bd.install) > 0 || l.has_install === true,
  };
}

export function deriveScopeInclusions(lines = [], { fuelPrice = 0, fuelSeparate = false } = {}) {
  const visible = lines.filter((l) => !l._is_fuel && l.show_on_customer_estimate !== false);
  const found = { materials: false, powder_coat: false, fabrication: false, install: false };
  const named = [];

  visible.forEach((l) => {
    const s = lineScope(l);
    // A fixed-price or legacy line has no cost model: it stands in for itself by name.
    if (!s.modeled) {
      const name = (l.service_name || l.name || l.description || "").trim();
      if (name && !named.includes(name)) named.push(name);
      return;
    }
    found.materials = found.materials || s.materials;
    found.powder_coat = found.powder_coat || s.powder_coat;
    found.fabrication = found.fabrication || s.fabrication;
    found.install = found.install || s.install;
  });

  const items = [];
  if (found.materials) items.push(SCOPE_LABELS.materials);
  if (found.powder_coat) items.push(SCOPE_LABELS.powder_coat);
  if (found.fabrication) items.push(SCOPE_LABELS.fabrication);
  if (found.install) items.push(SCOPE_LABELS.install);
  items.push(...named);
  if (fuelSeparate || n(fuelPrice) > 0) items.push(SCOPE_LABELS.delivery);
  return items;
}

export function resolveScopeInclusions(stored, lines, opts) {
  return Array.isArray(stored) ? stored : deriveScopeInclusions(lines, opts);
}