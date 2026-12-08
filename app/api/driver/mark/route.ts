import { sql } from '@/app/lib/db';
import { json, withDriver } from '@/app/lib/api-auth';
import { recordTransportEvent, type Kind } from '@/app/lib/transport';
import { isUuid } from '@/app/lib/utils';

// Manual fallback (damaged card): same effect as a scan, recorded with method = 'manual'
export const POST = withDriver(async (req, d) => {
  const body = (await req.json().catch(() => ({}))) as { studentId?: string; kind?: string };
  if ((body.kind !== 'picked_up' && body.kind !== 'dropped_off') || !isUuid(String(body.studentId ?? ''))) return json({ error: 'invalid_request' }, 400);
  if (!d.route_id || !d.route_name) return json({ error: 'no_route' }, 409);
  const [s] = await sql<{ id: string; full_name: string }[]>`
    SELECT id, full_name FROM students WHERE id = ${body.studentId!} AND school_id = ${d.school_id} AND transport_route_id = ${d.route_id} AND status = 'active'`;
  if (!s) return json({ error: 'not_on_route' }, 403);
  const r = await recordTransportEvent({
    schoolId: d.school_id, schoolName: d.school_name, routeId: d.route_id, routeName: d.route_name,
    student: { id: s.id, name: s.full_name }, driverId: d.id, kind: body.kind as Kind, method: 'manual',
  });
  return json({ status: r.status, kind: body.kind, at: r.at, student: { id: s.id, name: s.full_name } });
});
