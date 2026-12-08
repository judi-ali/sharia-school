import { sql } from './db';

// Push notifications through Expo's push service. Best effort: failures never break the caller.
export type PushMessage = { title: string; body: string; data?: Record<string, unknown> };
export type PushRole = 'parent' | 'driver' | 'staff';
export type PushItem = { role: PushRole; ownerId: string; title: string; body: string; data?: Record<string, unknown> };

async function deliver(messages: { to: string; title: string; body: string; data?: Record<string, unknown> }[]) {
  for (let i = 0; i < messages.length; i += 100) {
    const batch = messages.slice(i, i + 100);
    const res = await fetch('https://exp.host/--/api/v2/push/send', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify(batch.map((m) => ({ sound: 'default', channelId: 'default', ...m }))),
    });
    const out = (await res.json().catch(() => ({}))) as { data?: { status: string; details?: { error?: string } }[] };
    const dead = batch.filter((_, k) => out.data?.[k]?.details?.error === 'DeviceNotRegistered').map((m) => m.to);
    if (dead.length) await sql`DELETE FROM device_tokens WHERE token IN (SELECT jsonb_array_elements_text(${sql.json(dead)}::jsonb))`;
  }
}

// A different text per recipient (e.g. "your child was absent today")
export async function pushItems(items: PushItem[]) {
  try {
    if (items.length === 0) return;
    const rows = await sql<{ role: PushRole; owner_id: string; token: string }[]>`
      SELECT d.role, d.owner_id, d.token FROM device_tokens d
      JOIN jsonb_to_recordset(${sql.json(items.map((i) => ({ role: i.role, owner_id: i.ownerId })))}::jsonb) AS w(role text, owner_id uuid)
        ON w.role = d.role AND w.owner_id = d.owner_id`;
    await deliver(items.flatMap((i) =>
      rows.filter((r) => r.role === i.role && r.owner_id === i.ownerId).map((r) => ({ to: r.token, title: i.title, body: i.body, data: i.data }))));
  } catch (e) {
    console.error('push failed', e);
  }
}

export const pushTo = (role: PushRole, ids: string[], msg: PushMessage) =>
  pushItems([...new Set(ids)].map((id) => ({ role, ownerId: id, ...msg })));
export const sendPushToParents = (ids: string[], msg: PushMessage) => pushTo('parent', ids, msg);
export const pushEach = (items: { parentId: string; title: string; body: string; data?: Record<string, unknown> }[]) =>
  pushItems(items.map((i) => ({ role: 'parent' as const, ownerId: i.parentId, title: i.title, body: i.body, data: i.data })));

// Staff of a school who want this kind of alert (directors and admins)
export async function pushToStaff(schoolId: string, kind: 'messages' | 'transport', msg: PushMessage) {
  try {
    const rows = await sql<{ id: string }[]>`
      SELECT id FROM users WHERE school_id = ${schoolId} AND is_active
        AND ((${kind} = 'messages' AND notify_messages) OR (${kind} = 'transport' AND notify_transport))`;
    await pushTo('staff', rows.map((r) => r.id), msg);
  } catch (e) {
    console.error('push failed', e);
  }
}
