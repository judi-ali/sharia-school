import bcrypt from 'bcrypt';
import { sql } from '@/app/lib/db';
import { json, signToken } from '@/app/lib/parent-auth';
import { readJson } from '@/app/lib/parent-api';
import { normalizePhone } from '@/app/lib/utils';

const DUMMY_HASH = bcrypt.hashSync('not-a-real-password', 10); // equalises timing for unknown phones

export async function POST(req: Request) {
  try {
    const body = await readJson<{ phone: string; password: string }>(req);
    const phone = normalizePhone(String(body.phone ?? ''));
    const password = String(body.password ?? '');
    if (!phone || !password) return json({ error: 'invalid_request' }, 400);

    const [p] = await sql<
      { id: string; name: string; phone: string; password: string; must_change_password: boolean; token_version: number; locked_until: Date | null }[]
    >`SELECT id, name, phone, password, must_change_password, token_version, locked_until
      FROM parents WHERE phone = ${phone} AND is_active`;
    if (p?.locked_until && p.locked_until > new Date()) return json({ error: 'locked' }, 429);

    const ok = await bcrypt.compare(password, p?.password ?? DUMMY_HASH);
    if (!p || !ok) {
      if (p) {
        // 5 wrong passwords lock the account for 15 minutes
        await sql`
          UPDATE parents SET
            failed_attempts = CASE WHEN locked_until IS NOT NULL AND locked_until <= now() THEN 1 ELSE failed_attempts + 1 END,
            locked_until = CASE WHEN (CASE WHEN locked_until IS NOT NULL AND locked_until <= now() THEN 1 ELSE failed_attempts + 1 END) >= 5
                                THEN now() + INTERVAL '15 minutes' ELSE NULL END
          WHERE id = ${p.id}`;
      }
      return json({ error: 'invalid_credentials' }, 401);
    }
    await sql`UPDATE parents SET failed_attempts = 0, locked_until = NULL, last_login_at = now() WHERE id = ${p.id}`;
    return json({
      token: signToken(p.id, p.token_version),
      parent: { id: p.id, name: p.name, phone: p.phone },
      mustChangePassword: p.must_change_password,
    });
  } catch (e) {
    console.error(e);
    return json({ error: 'server_error' }, 500);
  }
}
