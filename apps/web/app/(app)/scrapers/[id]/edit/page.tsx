'use client';

import Link from 'next/link';
import { useParams } from 'next/navigation';
import { RecipeEditor, formFromScraper } from '@/components/recipe-editor';
import { useSession } from '@/components/session';
import { Empty, ErrorNotice, Loading, NotFound } from '@/components/ui';
import { useData } from '@/components/use-data';
import { useTitle } from '@/components/use-title';
import type { Scraper } from '@/lib/types';

export default function EditScraperPage() {
  const { id } = useParams<{ id: string }>();
  const { canEdit } = useSession();
  const { data, error, notFound, reload } = useData<Scraper>(`/scrapers/${id}`);
  useTitle(data ? `Edit ${data.name}` : 'Edit recipe');
  if (!canEdit) return <Empty title="Sign in to edit scrapers" />;
  if (notFound) return <NotFound what="scraper" href="/scrapers" back="Back to scrapers" />;
  if (error) return <ErrorNotice error={error} retry={reload} />;
  if (!data) return <Loading what="the recipe" />;
  return (
    <>
      <div className="page-head">
        <div>
          <Link href={`/scrapers/${id}`} className="crumb">
            ← {data.name}
          </Link>
          <h1>Edit recipe</h1>
          <p>Items keep their history as long as the key field gives the same value.</p>
        </div>
      </div>
      <RecipeEditor initial={formFromScraper(data)} scraperId={id} />
    </>
  );
}
