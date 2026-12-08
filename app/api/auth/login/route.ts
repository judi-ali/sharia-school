import bcrypt from 'bcrypt';
import { sql } from '@/app/lib/db';
import { json, signToken, TABLE, type Role } from '@/app/lib/api-auth';
import { normalizePhone } from '@/app/lib/utils';

const DUMMY_HASH = bcrypt.hashSync('not-a-real-password', 10); // equalises timing for unknown accounts

type Cand = { role: Role; id: string; name: string; hash: string; version: number; mustChange: boolean; locked: Date | null; extra: Record<string, unknown> };

// One login screen for everybody: an email is a school staff account; a phone number is a parent or a bus driver
async function candidates(login: string): Promise<Cand[]> {
  if (login.includes('@')) {
    const rows = await sql<{ id: string; name: string; email: string; role: string; school_name: string | null; password: string; token_version: number; locked_until: Date | null }[]>`
      SELECT u.id, u.name, u.email, u.role, sc.name AS school_name, u.password, u.token_version, u.locked_until
      FROM users u LEFT JOIN schools sc ON sc.id = u.school_id
      WHERE lower(u.email) = lower(${login}) AND u.is_active AND (u.school_id IS NULL OR sc.is_active)`;
    return rows.map((r) => ({ role: 'staff', id: r.id, name: r.name, hash: r.password, version: r.token_version, mustChange: false, locked: r.locked_until, extra: { email: r.email, staffRole: r.role, school: r.school_name } }));
  }
  const phone = normalizePhone(login);
  const [parents, drivers] = await Promise.all([
    sql<{ id: string; name: string; phone: string; password: string; token_version: number; must_change_password: boolean; locked_until: Date | null }[]>`
      SELECT id, name, phone, password, token_version, must_change_password, locked_until FROM parents WHERE phone = ${phone} AND is_active`,
    sql<{ id: string; name: string; phone: string; school_name: string; password: string; token_version: number; must_change_password: boolean; locked_until: Date | null }[]>`
      SELECT d.id, d.name, d.phone, s.name AS school_name, d.password, d.token_version, d.must_change_password, d.locked_until
      FROM drivers d JOIN schools s ON s.id = d.school_id AND s.is_active WHERE d.phone = ${phone} AND d.is_active`,
  ]);
  return [
    ...parents.map((r): Cand => ({ role: 'parent', id: r.id, name: r.name, hash: r.password, version: r.token_version, mustChange: r.must_change_password, locked: r.locked_until, extra: { phone: r.phone } })),
    ...drivers.map((r): Cand => ({ role: 'driver', id: r.id, name: r.name, hash: r.password, version: r.token_version, mustChange: r.must_change_password, locked: r.locked_until, extra: { phone: r.phone, school: r.school_name } })),
  ];
}

export async function POST(req: Request) {
  try {
    const body = (await req.json().catch(() => ({}))) as { login?: string; password?: string; role?: Role };
    const login = String(body.login ?? '').trim();
    const password = String(body.password ?? '');
    if (!login || !password) return json({ error: 'invalid_request' }, 400);

    const all = await candidates(login);
    const now = new Date();
    const open = all.filter((c) => !c.locked || c.locked <= now);
    if (all.length > 0 && open.length === 0) return json({ error: 'locked' }, 429);

    const matches: Cand[] = [];
    for (const c of open) if (await bcrypt.compare(password, c.hash)) matches.push(c);
    if (open.length === 0) await bcrypt.compare(password, DUMMY_HASH);

    if (matches.length === 0) {
      // 5 wrong passwords lock the account for 15 minutes
      for (const c of open) {
        await sql`
          UPDATE ${sql(TABLE[c.role])} SET
            failed_attempts = CASE WHEN locked_until IS NOT NULL AND locked_until <= now() THEN 1 ELSE failed_attempts + 1 END,
            locked_until = CASE WHEN (CASE WHEN locked_until IS NOT NULL AND locked_until <= now() THEN 1 ELSE failed_attempts + 1 END) >= 5
                                THEN now() + INTERVAL '15 minutes' ELSE NULL END
          WHERE id = ${c.id}`;
      }
      return json({ error: 'invalid_credentials' }, 401);
    }

    // the same phone can belong to a parent AND a bus driver: let the person choose
    const pool = body.role ? matches.filter((m) => m.role === body.role) : matches;
    if (pool.length === 0) return json({ error: 'invalid_credentials' }, 401);
    if (pool.length > 1) return json({ choose: pool.map((m) => m.role) });

    const c = pool[0];
    await sql`UPDATE ${sql(TABLE[c.role])} SET failed_attempts = 0, locked_until = NULL, last_login_at = now() WHERE id = ${c.id}`;
    return json({ token: signToken(c.role, c.id, c.version), role: c.role, user: { id: c.id, name: c.name, ...c.extra }, mustChangePassword: c.mustChange });
  } catch (e) {
    console.error(e);
    return json({ error: 'server_error' }, 500);
  }
}
