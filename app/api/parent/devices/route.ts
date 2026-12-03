import { sql } from '@/app/lib/db';
import { json, withParent } from '@/app/lib/parent-auth';
import { readJson } from '@/app/lib/parent-api';

const valid = (t: string) => /^Expo(nent)?PushToken\[.+\]$/.test(t);

// Register this phone for push notifications
export const POST = withParent(async (req, parent) => {
  const body = await readJson<{ token: string; platform: string }>(req);
  const token = String(body.token ?? '');
  if (!valid(token)) return json({ error: 'invalid_token' }, 400);
  await sql`
    INSERT INTO device_tokens (parent_id, token, platform) VALUES (${parent.id}, ${token}, ${String(body.platform ?? 'android').slice(0, 20)})
    ON CONFLICT (token) DO UPDATE SET parent_id = EXCLUDED.parent_id, platform = EXCLUDED.platform, updated_at = now()`;
  return json({ ok: true });
});

// Stop notifications on this phone (sign-out)
export const DELETE = withParent(async (req, parent) => {
  const body = await readJson<{ token: string }>(req);
  await sql`DELETE FROM device_tokens WHERE token = ${String(body.token ?? '')} AND parent_id = ${parent.id}`;
  return json({ ok: true });
});
