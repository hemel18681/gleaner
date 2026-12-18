'use client';

import { useEffect } from 'react';
import { documentTitle } from '@/lib/nav';

/** Sets the browser tab title for client pages, which can't export metadata. */
export function useTitle(title: string | undefined) {
  useEffect(() => {
    document.title = documentTitle(title);
  }, [title]);
}
