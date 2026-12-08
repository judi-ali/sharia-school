import { json, withStaff } from '@/app/lib/api-auth';
import { staffSummary } from '@/app/lib/staff-data';

export const GET = withStaff(async (_req, s) => json(await staffSummary(s.school_id!)));
