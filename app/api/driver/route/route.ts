import { json, withDriver } from '@/app/lib/api-auth';
import { routeStudents } from '@/app/lib/transport';
import { todayStr } from '@/app/lib/utils';

// The driver's students with today's pick-up / drop-off times
export const GET = withDriver(async (_req, d) => {
  if (!d.route_id) return json({ route: null, date: todayStr(), students: [] });
  const students = await routeStudents(d.school_id, d.route_id);
  return json({
    route: { id: d.route_id, name: d.route_name }, date: todayStr(),
    students: students.map((s) => ({ id: s.id, name: s.name, address: s.address, pickedUpAt: s.picked_at, droppedOffAt: s.dropped_at })),
  });
});
