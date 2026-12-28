import { createClientFromRequest } from 'npm:@base44/sdk@0.8.54';

// Upload a file to a job's Attachments tab.
// Body: { job_id, file_name, file_type?, category, file_content_base64 }
//
// Used by the app's MCP server so an AI assistant can attach a document or photo to a job.
// The caller must be signed in and able to edit the job: same organization as the job, and
// (when the org has configured the role permission matrix) a role with Edit or better on
// "Edit job details". The file is stored in the app's file storage and a JobAttachment
// record is created with the job's organization_id.

const MAX_BYTES = 20 * 1024 * 1024; // 20 MB decoded

function decodeBase64(input: string): Uint8Array {
  const clean = input.replace(/^data:[^;]*;base64,/, '').replace(/\s/g, '');
  if (!clean) throw new Error('empty');
  const binary = atob(clean);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

function rolesOf(user: any): string[] {
  if (Array.isArray(user?.roles) && user.roles.length) return user.roles.map((r: string) => String(r).toLowerCase());
  if (user?.role) return [String(user.role).toLowerCase()];
  return [];
}

export default async function (req) {
  try {
    const base44 = createClientFromRequest(req);
    const user = await base44.auth.me().catch((e) => (e.status === 401 ? null : Promise.reject(e)));
    const orgId = user?.organization_id || user?.data?.organization_id;
    if (!user || !orgId) {
      return Response.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const body = await req.json().catch(() => ({}));
    const job_id = typeof body.job_id === 'string' ? body.job_id.trim() : '';
    const file_name = typeof body.file_name === 'string' ? body.file_name.trim() : '';
    const category = typeof body.category === 'string' ? body.category.trim() : '';
    const content = typeof body.file_content_base64 === 'string' ? body.file_content_base64 : '';
    const file_type = typeof body.file_type === 'string' && body.file_type.trim()
      ? body.file_type.trim()
      : 'application/octet-stream';

    if (!job_id) return Response.json({ error: 'job_id is required' }, { status: 400 });
    if (!file_name) return Response.json({ error: 'file_name is required' }, { status: 400 });
    if (!category) return Response.json({ error: 'category is required' }, { status: 400 });
    if (!content) return Response.json({ error: 'file_content_base64 is required' }, { status: 400 });

    const job = await base44.entities.Job.get(job_id).catch((e) => (e.status === 404 ? null : Promise.reject(e)));
    if (!job) return Response.json({ error: 'Job not found' }, { status: 404 });
    if (job.organization_id !== orgId) {
      return Response.json({ error: 'Job not in your organization' }, { status: 403 });
    }

    // Honor the org's role permission matrix where it is configured: "Edit job details"
    // must be Edit (2) or Full Control (3) for at least one of the caller's roles.
    const permSets = await base44.entities.RolePermissionSet.filter({ organization_id: orgId }, '-updated_date', 1);
    const matrix = permSets?.[0]?.matrix || {};
    if (matrix && Object.keys(matrix).length) {
      const levels = rolesOf(user)
        .map((r) => matrix[r]?.jobs_edit)
        .filter((v) => typeof v === 'number');
      if (levels.length && !levels.some((v) => v >= 2)) {
        return Response.json({ error: 'Your role cannot edit jobs' }, { status: 403 });
      }
    }

    // Category must be one the shop actually has — a made-up name would not appear in the
    // Attachments tab, which groups files by the configured categories.
    const categories = await base44.entities.AttachmentCategory.filter({ is_active: true }, 'sort_order', 100);
    const list = Array.isArray(categories) ? categories : (categories?.items || []);
    let categoryName = category;
    if (list.length) {
      const match = list.find((c: any) => String(c.name || '').trim().toLowerCase() === category.toLowerCase());
      if (!match) {
        return Response.json({
          error: `Unknown category "${category}". Use one of: ${list.map((c: any) => c.name).join(', ')}`,
        }, { status: 400 });
      }
      categoryName = String(match.name).trim();
    }

    let bytes: Uint8Array;
    try {
      bytes = decodeBase64(content);
    } catch {
      return Response.json({ error: 'file_content_base64 is not valid base64' }, { status: 400 });
    }
    if (!bytes.length) return Response.json({ error: 'File is empty' }, { status: 400 });
    if (bytes.length > MAX_BYTES) {
      return Response.json({ error: 'File is larger than 20 MB' }, { status: 413 });
    }

    const file = new File([bytes], file_name, { type: file_type });
    const uploaded = await base44.integrations.Core.UploadPublicFile({ file });
    const file_url = uploaded?.file_url || uploaded?.url;
    if (!file_url) {
      return Response.json({ error: 'Upload failed' }, { status: 502 });
    }

    const attachment = await base44.entities.JobAttachment.create({
      job_id: job.id,
      job_number: job.job_number || undefined,
      organization_id: job.organization_id,
      category: categoryName,
      file_url,
      file_name,
      file_type,
      uploaded_by: user.full_name || user.email || 'MCP',
    });

    return Response.json({ ok: true, attachment }, { status: 200 });
  } catch (error) {
    return Response.json({ error: error.message }, { status: 500 });
  }
}