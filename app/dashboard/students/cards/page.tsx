import type { Metadata } from 'next';
import { fetchCardStudents } from '@/app/lib/data';
import { requireSchool } from '@/app/lib/session';
import { isUuid } from '@/app/lib/utils';
import { PageHeader } from '@/app/ui/kit';
import PrintButton from '@/app/ui/print-button';

export const metadata: Metadata = { title: 'بطاقات QR للطلاب' };

// ?student=… | ?group=… | ?route=…  (or nothing = every active student). Print it, or save each QR as PNG.
export default async function Page(props: { searchParams?: Promise<{ student?: string; group?: string; route?: string }> }) {
  const sp = await props.searchParams;
  const scope = await requireSchool();
  const ok = (v?: string) => (v && isUuid(v) ? v : undefined);
  const students = await fetchCardStudents({ studentId: ok(sp?.student), groupId: ok(sp?.group), routeId: ok(sp?.route) });
  return (
    <>
      <div className="no-print">
        <PageHeader title="بطاقات QR للطلاب" hint={`${students.length} بطاقة. اطبع الصفحة (ورق A4) وقصّ البطاقات، أو نزّل صورة كل رمز من صفحة الطالب.`} action={<PrintButton />} />
      </div>
      <div className="grid grid-cols-2 gap-3 print:grid-cols-3 lg:grid-cols-3">
        {students.map((s) => (
          <div key={s.id} className="break-inside-avoid rounded-xl border border-ink-200 bg-white p-3 text-center">
            <p className="text-[11px] text-ink-700">{scope.schoolName}</p>
            <p className="mt-1 font-display text-sm font-bold leading-snug">{s.full_name}</p>
            <p className="text-[11px] text-ink-600">{s.group_label ?? ''}{s.route_name ? ` · ${s.route_name}` : ''}</p>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={`/api/students/${s.id}/qr?scale=8`} alt={`رمز QR للطالب ${s.full_name}`} className="mx-auto mt-2 h-40 w-40" />
          </div>
        ))}
      </div>
    </>
  );
}
