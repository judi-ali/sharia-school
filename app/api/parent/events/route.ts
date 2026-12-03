import { json, withParent } from '@/app/lib/parent-auth';
import { listEvents } from '@/app/lib/parent-data';

export const GET = withParent(async (_req, parent) => {
  const rows = await listEvents(parent.id);
  return json({
    events: rows.map((e) => ({
      id: e.id, title: e.title, description: e.description, kind: e.kind, startsOn: e.starts_on, endsOn: e.ends_on,
      school: e.school_name, group: e.group_name,
    })),
  });
});
