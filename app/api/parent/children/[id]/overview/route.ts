import { json, withParent } from '@/app/lib/parent-auth';
import { getAttendance, getGrades, getTimetable, getTransportToday, listAnnouncements, listEvents, todayIndex } from '@/app/lib/parent-data';
import { mapChild, ownChild } from '@/app/lib/parent-api';
import { todayStr } from '@/app/lib/utils';

// Everything the home screen needs for one child
export const GET = withParent(async (_req, parent, ctx) => {
  const child = await ownChild(parent, (await ctx.params).id);
  if (!child) return json({ error: 'not_found' }, 404);
  const [events, announcements, bus] = await Promise.all([listEvents(parent.id), listAnnouncements(parent.id), child.route_name ? getTransportToday(child.id) : null]);
  const common = {
    child: mapChild(child),
    bus: bus && { route: child.route_name, driver: child.driver_name, phone: child.driver_phone, ...bus },
    events: events.slice(0, 3),
    announcements: announcements.slice(0, 2).map((a) => ({ id: a.id, title: a.title, createdAt: a.created_at, school: a.school_name, read: a.read })),
  };
  if (!child.enrollment_id || !child.group_id) return json({ ...common, enrolled: false });

  const today = todayStr();
  const [att, grades, tt] = await Promise.all([
    getAttendance(child.enrollment_id, today.slice(0, 7)),
    getGrades(child.enrollment_id),
    getTimetable(child.group_id, child.school_id),
  ]);
  const idx = todayIndex();
  const lessons = idx === null ? [] : tt.bell.filter((b) => b.kind === 'lesson').map((b) => {
    const e = tt.entries.find((x) => x.day === idx && x.period === b.period_no);
    return { label: b.label, starts: b.starts_at, ends: b.ends_at, subject: e?.subject ?? null, teacher: e?.teacher ?? null };
  });
  const count = (s: string) => att.records.filter((r) => r.status === s).length;
  return json({
    ...common, enrolled: true,
    today: { date: today, schoolDay: idx !== null, status: att.records.find((r) => r.date === today)?.status ?? null, lessons },
    attendance: { year: att.summary, month: { present: count('present'), late: count('late'), absent: count('absent'), excused: count('excused') } },
    totals: grades.totals,
  });
});
