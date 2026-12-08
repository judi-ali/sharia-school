import { z } from 'zod';
import { json, withStaff } from '@/app/lib/api-auth';
import { scopeOf, staffAnnouncements, staffCreateAnnouncement } from '@/app/lib/staff-data';

export const GET = withStaff(async (_req, s) => {
  const rows = await staffAnnouncements(s.school_id!);
  return json({
    announcements: rows.map((a) => ({ id: a.id, title: a.title, body: a.body, createdAt: a.created_at, by: a.created_by_name, group: a.group_label, reads: Number(a.reads) })),
  });
});

const New = z.object({
  title: z.string().trim().min(1).max(200), body: z.string().trim().min(1).max(4000),
  groupId: z.string().uuid().nullable().optional(),
});

export const POST = withStaff(async (req, s) => {
  const p = New.safeParse(await req.json().catch(() => ({})));
  if (!p.success) return json({ error: 'invalid_request' }, 400);
  try {
    const id = await staffCreateAnnouncement(scopeOf(s), p.data.title, p.data.body, p.data.groupId ?? null);
    return json({ id }, 201);
  } catch (e) {
    return (e as { code?: string })?.code === '23503' ? json({ error: 'invalid_request' }, 400) : json({ error: 'server_error' }, 500);
  }
});
