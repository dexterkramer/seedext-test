import { t } from '../i18n';
import type { ComponentProps } from 'react';
import { RefreshCw } from 'lucide-react';

// Local shadcn/ui primitives with native elements and workspace theme tokens.
export function Button({ className = '', ...props }: ComponentProps<'button'>) {
  return (
    <button
      type="button"
      data-slot="button"
      className={
        'inline-flex cursor-pointer items-center justify-center gap-2 rounded-xl bg-primary px-4 py-3 text-sm font-semibold text-white shadow-sm transition hover:brightness-110 disabled:pointer-events-none disabled:opacity-60 [&_svg]:size-4 ' +
        className
      }
      {...props}
    />
  );
}
export function Card({ className = '', ...props }: ComponentProps<'section'>) {
  return (
    <section
      data-slot="card"
      className={'rounded-2xl border border-line bg-white ' + className}
      {...props}
    />
  );
}
export function Skeleton() {
  return (
    <div role="status" aria-label={t.common.loading} className="space-y-4 py-6">
      {['w-2/3', 'w-full', 'w-4/5'].map((width) => (
        <div
          key={width}
          data-slot="skeleton"
          className={'h-5 rounded-lg bg-slate-100 motion-safe:animate-pulse ' + width}
        />
      ))}
    </div>
  );
}

export function LoadError({ retry, label }: { retry: () => void; label: string }) {
  return (
    <div
      role="alert"
      className="my-4 space-y-3 rounded-xl bg-orange-50 p-5 text-sm text-orange-950"
    >
      <p>{label}</p>
      <Button onClick={retry}>
        <RefreshCw />
        {t.common.retry}
      </Button>
    </div>
  );
}
