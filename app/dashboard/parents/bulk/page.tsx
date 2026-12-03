import type { Metadata } from 'next';
import { PageHeader } from '@/app/ui/kit';
import BulkParents from '@/app/ui/bulk-parents';
import { requireSchool } from '@/app/lib/session';

export const metadata: Metadata = { title: 'إنشاء حسابات أولياء الأمور' };

export default async function Page() {
  await requireSchool();
  return (
    <>
      <PageHeader title="إنشاء حسابات أولياء الأمور تلقائياً"
        hint="يُنشأ حساب لكل رقم هاتف مسجّل لطلاب نشطين بلا ولي أمر (الإخوة بالرقم نفسه يُربطون بحساب واحد). تظهر كلمات المرور المؤقتة مرة واحدة هنا فقط؛ سلّمها لأولياء الأمور ويُطلب منهم تغييرها عند أول دخول." />
      <BulkParents />
    </>
  );
}
