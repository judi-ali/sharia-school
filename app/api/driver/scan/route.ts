import { sql } from '@/app/lib/db';
import { json, withDriver } from '@/app/lib/api-auth';
import { parseQr, recordTransportEvent, type Kind } from '@/app/lib/transport';

// Scan a student's QR card: kind = picked_up (heading to school) or dropped_off (arrived at the home stop, انصراف)
export const POST = withDriver(async (req, d) => {
  const body = (await req.json().catch(() => ({}))) as { code?: string; kind?: string };
  const token = parseQr(String(body.code ?? ''));
  if (body.kind !== 'picked_up' && body.kind !== 'dropped_off') return json({ error: 'invalid_request' }, 400);
  if (!d.route_id || !d.route_name) return json({ error: 'no_route' }, 409);
  if (!token) return json({ error: 'unknown_code' }, 404);
  const [s] = await sql<{ id: string; full_name: string; transport_route_id: string | null; status: string }[]>`
    SELECT id, full_name, transport_route_id, status FROM students WHERE qr_token = ${token} AND school_id = ${d.school_id}`;
  if (!s) return json({ error: 'unknown_code' }, 404);
  if (s.status !== 'active') return json({ error: 'inactive_student', student: { id: s.id, name: s.full_name } }, 409);
  if (s.transport_route_id !== d.route_id) return json({ error: 'not_on_route', student: { id: s.id, name: s.full_name } }, 403);
  const r = await recordTransportEvent({
    schoolId: d.school_id, schoolName: d.school_name, routeId: d.route_id, routeName: d.route_name,
    student: { id: s.id, name: s.full_name }, driverId: d.id, kind: body.kind as Kind, method: 'qr',
  });
  return json({ status: r.status, kind: body.kind, at: r.at, student: { id: s.id, name: s.full_name } });
});
