import { json, withParent } from '@/app/lib/parent-auth';
import { getAttendance } from '@/app/lib/parent-data';
import { ownChild } from '@/app/lib/parent-api';
import { todayStr } from '@/app/lib/utils';

// ?month=YYYY-MM (default: this month)
export const GET = withParent(async (req, parent, ctx) => {
  const child = await ownChild(parent, (await ctx.params).id);
  if (!child) return json({ error: 'not_found' }, 404);
  const q = new URL(req.url).searchParams.get('month') ?? '';
  const month = /^\d{4}-(0[1-9]|1[0-2])$/.test(q) ? q : todayStr().slice(0, 7);
  if (!child.enrollment_id) return json({ month, records: [], summary: { present: 0, late: 0, absent: 0, excused: 0, total: 0, rate: null } });
  return json(await getAttendance(child.enrollment_id, month));
});
