import { base44 } from "@/api/base44Client";

const normalize = (s) => (s || "").toLowerCase().replace(/[^a-z0-9]/g, "");

/**
 * Adds a job site address to the customer's saved locations directory.
 * Does nothing when the address is blank or already saved for that customer,
 * so saving a job repeatedly never creates duplicates.
 * Returns the created location entry, or null when nothing was added.
 */
export async function saveJobLocation(customerId, { address, label, street, city, state, zip, lat, lng } = {}) {
  if (!customerId || !address?.trim()) return null;

  const customer = await base44.entities.Customer.get(customerId);
  const locations = customer.locations || [];
  const key = normalize(address);
  if (locations.some(l => normalize(l.address || [l.street, l.city, l.state, l.zip].filter(Boolean).join(", ")) === key)) {
    return null;
  }

  const name = label?.trim() || "Job Site";
  const entry = {
    id: crypto.randomUUID(),
    label: name,
    display_name: name,
    street: street || "",
    city: city || "",
    state: state || "",
    zip: zip || "",
    lat: lat ?? null,
    lng: lng ?? null,
    address: address.trim(),
    created_at: new Date().toISOString(),
  };

  await base44.entities.Customer.update(customerId, { locations: [...locations, entry] });
  return entry;
}