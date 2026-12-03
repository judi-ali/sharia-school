import { sql } from './db';

// Push notifications through Expo's push service. Best effort: failures never break the caller.
export type PushMessage = { title: string; body: string; data?: Record<string, unknown> };

export async function sendPushToParents(parentIds: string[], msg: PushMessage) {
  try {
    if (parentIds.length === 0) return;
    const rows = await sql<{ token: string }[]>`
      SELECT token FROM device_tokens
      WHERE parent_id IN (SELECT jsonb_array_elements_text(${sql.json([...new Set(parentIds)])}::jsonb)::uuid)`;
    const tokens = rows.map((r) => r.token);
    for (let i = 0; i < tokens.length; i += 100) {
      const batch = tokens.slice(i, i + 100);
      const res = await fetch('https://exp.host/--/api/v2/push/send', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify(batch.map((to) => ({ to, sound: 'default', channelId: 'default', ...msg }))),
      });
      const out = (await res.json()) as { data?: { status: string; details?: { error?: string } }[] };
      // drop tokens of uninstalled apps
      const dead = batch.filter((_, k) => out.data?.[k]?.details?.error === 'DeviceNotRegistered');
      if (dead.length) await sql`DELETE FROM device_tokens WHERE token IN (SELECT jsonb_array_elements_text(${sql.json(dead)}::jsonb))`;
    }
  } catch (e) {
    console.error('push failed', e);
  }
}

// One notification per item (different text per parent), e.g. "your child was absent today"
export async function pushEach(items: { parentId: string; title: string; body: string; data?: Record<string, unknown> }[]) {
  try {
    if (items.length === 0) return;
    const rows = await sql<{ parent_id: string; token: string }[]>`
      SELECT parent_id, token FROM device_tokens
      WHERE parent_id IN (SELECT jsonb_array_elements_text(${sql.json([...new Set(items.map((i) => i.parentId))])}::jsonb)::uuid)`;
    const messages = items.flatMap((i) =>
      rows.filter((r) => r.parent_id === i.parentId).map((r) => ({ to: r.token, sound: 'default', channelId: 'default', title: i.title, body: i.body, data: i.data })),
    );
    for (let k = 0; k < messages.length; k += 100) {
      await fetch('https://exp.host/--/api/v2/push/send', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify(messages.slice(k, k + 100)),
      });
    }
  } catch (e) {
    console.error('push failed', e);
  }
}
