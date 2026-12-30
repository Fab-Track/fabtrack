// One org + year scoped job-number sequence, shared by every job create path.
// Format: <PREFIX>-<YYYY>-<NNNN>, e.g. HCMW-2026-9408. Next number is max + 1 of the
// org's existing numbers for the current year, advanced until a free one is found.

const PAGE_SIZE = 500;
const MAX_PAGES = 10;

export function jobPrefix(org) {
  const raw = String(org?.slug || org?.name || "JOB").replace(/[^a-zA-Z0-9]/g, "").toUpperCase();
  return raw.slice(0, 6) || "JOB";
}

export function formatJobNumber(prefix, year, seq) {
  return `${prefix}-${year}-${String(seq).padStart(4, "0")}`;
}

// Every job_number in the org, read with an explicit high limit and paged.
export async function collectJobNumbers(client, orgId) {
  const numbers = [];
  let cursor = null;
  for (let page = 0; page < MAX_PAGES; page += 1) {
    const options = cursor ? { limit: PAGE_SIZE, cursor } : { limit: PAGE_SIZE };
    const result = await client.entities.Job.filter({ organization_id: orgId }, options);
    const items = Array.isArray(result) ? result : (result?.items || []);
    for (const job of items) {
      if (job?.job_number) numbers.push(String(job.job_number).trim());
    }
    if (Array.isArray(result) || !result?.has_more || !result?.next_cursor) break;
    cursor = result.next_cursor;
  }
  return numbers;
}

export function nextFreeJobNumber(used, prefix, year) {
  const taken = new Set(used.map((n) => n.toLowerCase()));
  const pattern = new RegExp(`^${prefix}-${year}-(\\d+)$`, "i");
  let max = 0;
  for (const n of used) {
    const match = pattern.exec(n);
    if (match) max = Math.max(max, Number(match[1]));
  }
  let seq = max + 1;
  let number = formatJobNumber(prefix, year, seq);
  while (taken.has(number.toLowerCase())) {
    seq += 1;
    number = formatJobNumber(prefix, year, seq);
  }
  return { number, max };
}

// A typed number is a suggestion: used when free, otherwise the next free one is returned.
export function resolveJobNumber(used, prefix, year, desired) {
  const { number: next, max } = nextFreeJobNumber(used, prefix, year);
  const typed = String(desired || "").trim();
  if (!typed) return { number: next, available: true, conflict: null, suggested: next, max };
  const taken = used.some((n) => n.toLowerCase() === typed.toLowerCase());
  if (taken) return { number: next, available: false, conflict: typed, suggested: next, max };
  return { number: typed, available: true, conflict: null, suggested: next, max };
}

async function loadPrefix(client, orgId) {
  const org = await client.entities.Organization.get(orgId).catch((e) => (e.status === 404 ? null : Promise.reject(e)));
  return jobPrefix(org);
}

// Next free number for this org and the current year.
export async function nextJobNumber(client, { orgId, desired = "", excludeNumber = "" }) {
  const prefix = await loadPrefix(client, orgId);
  const year = new Date().getFullYear();
  const excluded = String(excludeNumber || "").toLowerCase();
  const used = (await collectJobNumbers(client, orgId)).filter((n) => n.toLowerCase() !== excluded);
  return { ...resolveJobNumber(used, prefix, year, desired), prefix, year };
}

// After the write: if another job already carries this number (two creates raced),
// move this job to the next free one and return the number it ended up with.
export async function ensureJobNumberUnique(client, { orgId, job }) {
  const current = String(job?.job_number || "").trim();
  if (!current) return null;
  const prefix = await loadPrefix(client, orgId);
  const year = new Date().getFullYear();
  const used = await collectJobNumbers(client, orgId);
  const clashes = used.filter((n) => n.toLowerCase() === current.toLowerCase());
  if (clashes.length < 2) return current;
  const { number } = nextFreeJobNumber(used, prefix, year);
  await client.entities.Job.update(job.id, { job_number: number });
  return number;
}