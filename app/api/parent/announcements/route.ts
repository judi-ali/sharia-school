import { json, withParent } from '@/app/lib/parent-auth';
import { listAnnouncements } from '@/app/lib/parent-data';

export const GET = withParent(async (_req, parent) => {
  const rows = await listAnnouncements(parent.id);
  return json({
    announcements: rows.map((a) => ({
      id: a.id, title: a.title, body: a.body, createdAt: a.created_at, by: a.created_by_name,
      school: a.school_name, group: a.group_name, read: a.read,
    })),
  });
});
