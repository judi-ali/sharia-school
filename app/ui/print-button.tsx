'use client';

export default function PrintButton({ label = 'طباعة' }: { label?: string }) {
  return (
    <button type="button" onClick={() => window.print()} className="inline-flex h-10 items-center rounded-lg bg-ink-800 px-4 text-sm font-medium text-white hover:bg-ink-700">
      {label}
    </button>
  );
}
