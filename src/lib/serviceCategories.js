// The one vocabulary for an estimate's Primary Service Category. The rich estimate page and
// the category reports both read this list, so a saved category always lands in a report bucket.
export const SERVICE_CATEGORIES = [
  "Railing",
  "Staircase",
  "Gates",
  "Structural",
  "Grab Rails",
  "Chimney Caps",
  "Planter Box",
  "Other / Custom",
];

// Older records and the modal editor use the schema enum's singular "Gate".
const LEGACY = { gate: "Gates" };

export function normalizeServiceCategory(value) {
  const raw = (value || "").trim();
  if (!raw) return "";
  const legacy = LEGACY[raw.toLowerCase()];
  if (legacy) return legacy;
  const hit = SERVICE_CATEGORIES.find((c) => c.toLowerCase() === raw.toLowerCase());
  return hit || raw;
}

// The category of the estimate's dominant line: the highest-value line that came from the
// catalog. Only a fallback — a category the estimator picked always wins. Older and
// wizard-created lines store only the item name, so an exact name match resolves those too.
export function defaultServiceCategory(lines, items, categories) {
  const nameKey = (v) => (v || "").trim().toLowerCase();
  const catalogItem = (line) => {
    const byId = (items || []).find((i) => i.id === line.service_catalog_id);
    if (byId) return byId;
    const key = nameKey(line.service_name);
    return key ? (items || []).find((i) => i.category_id && nameKey(i.name) === key) : null;
  };
  const scored = (lines || [])
    .map((line) => {
      const item = catalogItem(line);
      const category = (categories || []).find((c) => c.id === item?.category_id);
      if (!category) return null;
      return { name: normalizeServiceCategory(category.name), total: Number(line.total) || 0 };
    })
    .filter(Boolean);
  if (!scored.length) return "";
  const top = scored.reduce((best, cur) => (cur.total > best.total ? cur : best), scored[0]);
  return SERVICE_CATEGORIES.includes(top.name) ? top.name : "";
}