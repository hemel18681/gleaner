"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import {
  IMPORT_KEY,
  RecipeEditor,
  blankForm,
  type ScraperForm,
} from "@/components/recipe-editor";
import { useSession } from "@/components/session";
import { Empty } from "@/components/ui";
import { useTitle } from "@/components/use-title";

export default function NewScraperPage() {
  const { canEdit, demoShopUrl, editBlockedReason } = useSession();
  useTitle("New scraper");
  const [initial, setInitial] = useState<ScraperForm>();
  const [imported, setImported] = useState(false);

  // Read the imported recipe once and keep it, so a second run of the effect (React's development
  // double run, or the session loading the practice-shop address) can't swap it for a blank form.
  const importedForm = useRef<ScraperForm | null | undefined>(undefined);

  useEffect(() => {
    if (importedForm.current === undefined) {
      importedForm.current = null;
      const wantsImport = new URLSearchParams(window.location.search).get(
        "import",
      );
      const stored = wantsImport ? sessionStorage.getItem(IMPORT_KEY) : null;
      if (stored) {
        try {
          importedForm.current = JSON.parse(stored) as ScraperForm;
        } catch {
          /* fall through to a blank form */
        }
      }
      sessionStorage.removeItem(IMPORT_KEY);
    }
    if (importedForm.current) {
      setInitial(importedForm.current);
      setImported(true);
      return;
    }
    setInitial(blankForm(demoShopUrl));
  }, [demoShopUrl]);

  if (!canEdit)
    return (
      <div className="card">
        <Empty title="Only admins can add scrapers">
          <p>{editBlockedReason}</p>
          <Link className="btn" href="/scrapers">
            Back to scrapers
          </Link>
        </Empty>
      </div>
    );
  return (
    <>
      <div className="page-head">
        <div>
          <Link href="/scrapers" className="crumb">
            ← Scrapers
          </Link>
          <h1>{imported ? "Imported recipe" : "New scraper"}</h1>
          <p>
            {imported
              ? "Check it with Test recipe before you create it. It starts with its schedule off."
              : "It starts filled in for the practice shop. Change the address and selectors for your own site, then test."}
          </p>
        </div>
      </div>
      {initial && <RecipeEditor initial={initial} />}
    </>
  );
}
