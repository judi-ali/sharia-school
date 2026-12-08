import { json, withStaff } from '@/app/lib/api-auth';
import { staffGroups } from '@/app/lib/staff-data';

export const GET = withStaff(async (_req, s) => json({ groups: await staffGroups(s.school_id!) }));
