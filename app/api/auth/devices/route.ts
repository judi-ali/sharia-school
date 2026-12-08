import { sql } from '@/app/lib/db';
import { json, withAny } from '@/app/lib/api-auth';

const valid = (t: string) => /^Expo(nent)?PushToken\[.+\]$/.test(t);

// Register this phone for push notifications (any role)
export const POST = withAny(async (req, who) => {
  const body = (await req.json().catch(() => ({}))) as { token?: string; platform?: string };
  const token = String(body.token ?? '');
  if (!valid(token)) return json({ error: 'invalid_token' }, 400);
  await sql`
    INSERT INTO device_tokens (role, owner_id, token, platform) VALUES (${who.role}, ${who.id}, ${token}, ${String(body.platform ?? 'android').slice(0, 20)})
    ON CONFLICT (token) DO UPDATE SET role = EXCLUDED.role, owner_id = EXCLUDED.owner_id, platform = EXCLUDED.platform, updated_at = now()`;
  return json({ ok: true });
});

// Stop notifications on this phone (sign-out)
export const DELETE = withAny(async (req, who) => {
  const body = (await req.json().catch(() => ({}))) as { token?: string };
  await sql`DELETE FROM device_tokens WHERE token = ${String(body.token ?? '')} AND role = ${who.role} AND owner_id = ${who.id}`;
  return json({ ok: true });
});
