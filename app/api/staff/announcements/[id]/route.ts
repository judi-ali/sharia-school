import { json, withStaff } from '@/app/lib/api-auth';
import { scopeOf, staffDeleteAnnouncement } from '@/app/lib/staff-data';
import { isUuid } from '@/app/lib/utils';

export const DELETE = withStaff(async (_req, s, ctx) => {
  const { id } = await ctx.params;
  if (!isUuid(id)) return json({ error: 'not_found' }, 404);
  return (await staffDeleteAnnouncement(scopeOf(s), id)) ? json({ ok: true }) : json({ error: 'not_found' }, 404);
});
