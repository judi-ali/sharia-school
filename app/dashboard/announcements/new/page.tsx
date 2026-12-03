import type { Metadata } from 'next';
import { fetchGroupOptions } from '@/app/lib/data';
import { createAnnouncement } from '@/app/lib/comms-actions';
import { PageHeader } from '@/app/ui/kit';
import { FormShell, Input, Select, Textarea } from '@/app/ui/form';

export const metadata: Metadata = { title: 'إعلان جديد' };

export default async function Page() {
  const groups = await fetchGroupOptions();
  return (
    <>
      <PageHeader title="إعلان جديد" hint="بعد النشر يصل إشعار إلى هواتف أولياء الأمور المعنيّين، ولا يمكن تعديل الإعلان (يمكن حذفه)." />
      <FormShell action={createAnnouncement} cancelHref="/dashboard/announcements" submitLabel="نشر الإعلان">
        <div className="md:col-span-2"><Input name="title" label="العنوان" required maxLength={200} /></div>
        <div className="md:col-span-2"><Textarea name="body" label="نص الإعلان" rows={6} required maxLength={4000} /></div>
        <Select name="class_group_id" label="موجّه إلى" options={groups} empty="كل المدرسة" />
      </FormShell>
    </>
  );
}
