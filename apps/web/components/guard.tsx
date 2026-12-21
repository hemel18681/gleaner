'use client';

import Link from 'next/link';
import type { ReactNode } from 'react';
import { useToast } from './feedback';
import { useSession } from './session';

/**
 * Change buttons stay visible to viewers and demo visitors, so the page looks the same for
 * everyone, and say why they won't work when pressed instead of doing nothing.
 */
export function useGuard() {
  const { canEdit, editBlockedReason } = useSession();
  const toast = useToast();
  return <A extends unknown[]>(fn: (...args: A) => unknown) =>
    (...args: A) => {
      if (!canEdit) {
        toast(editBlockedReason, { tone: 'bad' });
        return;
      }
      return fn(...args);
    };
}

/** A link to a page that changes things (New scraper, Edit recipe). For people who can't, it explains instead. */
export function EditLink({ href, className = 'btn', children }: { href: string; className?: string; children: ReactNode }) {
  const { canEdit } = useSession();
  const guard = useGuard();
  if (canEdit)
    return (
      <Link href={href} className={className}>
        {children}
      </Link>
    );
  return (
    <button type="button" className={`${className.replace('btn-primary', '').trim()} needs-edit`} aria-disabled="true" onClick={guard(() => undefined)}>
      {children}
    </button>
  );
}
