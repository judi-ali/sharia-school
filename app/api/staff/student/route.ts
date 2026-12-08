import { json, withStaff } from '@/app/lib/api-auth';
import { lookupStudent } from '@/app/lib/staff-data';
import { parseQr } from '@/app/lib/transport';

// ?code=shq1:<token>  — what a staff member sees after scanning a student's card
export const GET = withStaff(async (req, s) => {
  const token = parseQr(new URL(req.url).searchParams.get('code') ?? '');
  if (!token) return json({ error: 'unknown_code' }, 404);
  const st = await lookupStudent(s.school_id!, token);
  if (!st) return json({ error: 'unknown_code' }, 404);
  return json({
    student: {
      id: st.id, name: st.full_name, status: st.status, address: st.address, group: st.group_label, route: st.route_name,
      attendanceToday: st.attendance_today, pickedUpAt: st.pickedUpAt, droppedOffAt: st.droppedOffAt,
      phones: [st.guardian_phone, st.guardian_phone2].filter(Boolean),
      parents: st.parents,
    },
  });
});
