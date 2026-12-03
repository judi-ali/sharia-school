import { json, withParent } from '@/app/lib/parent-auth';
import { getTimetable, todayIndex } from '@/app/lib/parent-data';
import { ownChild } from '@/app/lib/parent-api';

const DAYS = ['الأحد', 'الاثنين', 'الثلاثاء', 'الأربعاء', 'الخميس'];

// Five days, each with the school day in order: assembly, lessons and breaks
export const GET = withParent(async (_req, parent, ctx) => {
  const child = await ownChild(parent, (await ctx.params).id);
  if (!child) return json({ error: 'not_found' }, 404);
  if (!child.group_id) return json({ days: [], today: todayIndex() });
  const { bell, entries } = await getTimetable(child.group_id, child.school_id);
  const days = DAYS.map((name, day) => ({
    day, name,
    slots: bell.map((b) => {
      const e = b.kind === 'lesson' ? entries.find((x) => x.day === day && x.period === b.period_no) : null;
      return { kind: b.kind, label: b.label, starts: b.starts_at, ends: b.ends_at, note: b.note, subject: e?.subject ?? null, teacher: e?.teacher ?? null };
    }),
  }));
  return json({ days, today: todayIndex() });
});
