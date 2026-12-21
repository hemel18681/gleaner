'use client';

import { useEffect } from 'react';
import { documentTitle } from '@/lib/nav';

/**
 * Sets the browser tab title for client pages, which can't export metadata. Next.js
 * puts the layout's title back after some navigations and query changes, so the title is
 * set again whenever something else replaces it while this page is showing.
 */
export function useTitle(title: string | undefined) {
  useEffect(() => {
    const wanted = documentTitle(title);
    document.title = wanted;
    const head = document.querySelector('head');
    if (!head) return;
    const observer = new MutationObserver(() => {
      if (document.title !== wanted) document.title = wanted;
    });
    observer.observe(head, { subtree: true, childList: true, characterData: true });
    return () => observer.disconnect();
  }, [title]);
}
