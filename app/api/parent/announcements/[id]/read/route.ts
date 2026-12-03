import { json, withParent } from '@/app/lib/parent-auth';
import { markAnnouncementRead } from '@/app/lib/parent-data';
import { isUuid } from '@/app/lib/utils';

export const POST = withParent(async (_req, parent, ctx) => {
  const { id } = await ctx.params;
  if (!isUuid(id)) return json({ error: 'not_found' }, 404);
  await markAnnouncementRead(parent.id, id);
  return json({ ok: true });
});
