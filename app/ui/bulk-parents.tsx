'use client';

import { useActionState } from 'react';
import { bulkCreateParents, type BulkRow } from '@/app/lib/comms-actions';
import type { State } from '@/app/lib/types';
import { SubmitButton } from '@/app/ui/form';
import { tableWrap, td, th } from '@/app/ui/styles';

// Creates the accounts and shows the one-time passwords (printable)
export default function BulkParents() {
  const [state, action] = useActionState<State>(bulkCreateParents, {});
  const rows = (state.data as BulkRow[] | undefined) ?? [];
  return (
    <div>
      <form action={action} className="flex flex-wrap items-center gap-3 rounded-xl border border-ink-100 bg-white p-5">
        <SubmitButton>إنشاء الحسابات الآن</SubmitButton>
        {state.message && <p className={state.ok ? 'text-sm text-ink-700' : 'text-sm text-red-700'}>{state.message}</p>}
      </form>
      {rows.length > 0 && (
        <>
          <div className="mt-5 flex items-center justify-between print:hidden">
            <h2 className="font-display text-lg font-bold">بيانات الدخول ({rows.length})</h2>
            <button type="button" onClick={() => window.print()} className="rounded-lg border border-ink-200 bg-white px-4 py-2 text-sm hover:bg-ink-50">
              طباعة
            </button>
          </div>
          <div className={tableWrap}>
            <table className="min-w-full text-sm">
              <thead className="border-b border-ink-100 bg-ink-50">
                <tr><th className={th}>ولي الأمر</th><th className={th}>الأبناء</th><th className={th}>رقم الهاتف (اسم الدخول)</th><th className={th}>كلمة المرور المؤقتة</th></tr>
              </thead>
              <tbody className="divide-y divide-ink-100">
                {rows.map((r) => (
                  <tr key={r.phone}>
                    <td className={td}>{r.parent}</td>
                    <td className={td}>{r.students.join('، ')}</td>
                    <td className={td} dir="ltr">{r.phone}</td>
                    <td className={`${td} font-mono`} dir="ltr">{r.password ?? 'حساب موجود مسبقاً (بكلمة مروره)'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </div>
  );
}
