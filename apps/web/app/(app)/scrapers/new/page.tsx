'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { RecipeEditor, blankForm, type ScraperForm } from '@/components/recipe-editor';
import { useSession } from '@/components/session';
import { Empty } from '@/components/ui';
import { useTitle } from '@/components/use-title';

export default function NewScraperPage() {
  const { canEdit } = useSession();
  useTitle('New scraper');
  const [initial, setInitial] = useState<ScraperForm>();
  // The practice shop lives on the same origin as the dashboard (through the /demo-shop proxy).
  useEffect(() => setInitial(blankForm(window.location.origin)), []);

  if (!canEdit) return <Empty title="Sign in to add scrapers" />;
  return (
    <>
      <div className="page-head">
        <div>
          <Link href="/scrapers" className="crumb">
            ← Scrapers
          </Link>
          <h1>New scraper</h1>
          <p>It starts filled in for the practice shop. Change the address and selectors for your own site, then test.</p>
        </div>
      </div>
      {initial && <RecipeEditor initial={initial} />}
    </>
  );
}
