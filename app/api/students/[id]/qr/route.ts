import { sql } from '@/app/lib/db';
import { getScope } from '@/app/lib/session';
import { qrPng } from '@/app/lib/png';
import { QR_PREFIX } from '@/app/lib/transport';
import { isUuid } from '@/app/lib/utils';

// The student's QR code as a PNG (school staff only). ?download=1 → file download, ?scale=4..30 → size
export async function GET(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const scope = await getScope();
  if (!scope?.schoolId) return new Response('Unauthorized', { status: 401 });
  const { id } = await ctx.params;
  if (!isUuid(id)) return new Response('Not found', { status: 404 });
  const [s] = await sql<{ full_name: string; qr_token: string }[]>`
    SELECT full_name, qr_token FROM students WHERE id = ${id} AND school_id = ${scope.schoolId}`;
  if (!s) return new Response('Not found', { status: 404 });

  const url = new URL(req.url);
  const scale = Math.min(30, Math.max(4, Number(url.searchParams.get('scale')) || 10));
  const png = qrPng(QR_PREFIX + s.qr_token, scale);
  const headers: Record<string, string> = { 'Content-Type': 'image/png', 'Cache-Control': 'private, no-store' };
  if (url.searchParams.get('download') === '1') {
    headers['Content-Disposition'] = `attachment; filename="student-qr.png"; filename*=UTF-8''${encodeURIComponent(`qr-${s.full_name}.png`)}`;
  }
  return new Response(new Uint8Array(png), { headers });
}
