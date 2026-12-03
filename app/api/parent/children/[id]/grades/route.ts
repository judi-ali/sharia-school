import { json, withParent } from '@/app/lib/parent-auth';
import { getGrades } from '@/app/lib/parent-data';
import { ownChild } from '@/app/lib/parent-api';

export const GET = withParent(async (_req, parent, ctx) => {
  const child = await ownChild(parent, (await ctx.params).id);
  if (!child) return json({ error: 'not_found' }, 404);
  if (!child.enrollment_id) return json({ subjects: [], totals: null });
  return json(await getGrades(child.enrollment_id));
});
