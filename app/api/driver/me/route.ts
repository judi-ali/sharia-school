import { json, withDriver } from '@/app/lib/api-auth';
import { routeStudents } from '@/app/lib/transport';

export const GET = withDriver(async (_req, d) => {
  const students = d.route_id ? await routeStudents(d.school_id, d.route_id) : [];
  return json({
    driver: { id: d.id, name: d.name, phone: d.phone, school: d.school_name },
    route: d.route_id ? { id: d.route_id, name: d.route_name } : null,
    counts: { students: students.length, pickedUp: students.filter((s) => s.picked_at).length, droppedOff: students.filter((s) => s.dropped_at).length },
  });
});
