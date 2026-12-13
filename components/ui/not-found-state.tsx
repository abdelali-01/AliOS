import Link from "next/link";
import { OpenSearchButton } from "./open-search-button";
import { PeekCard } from "../illustrations/peek-card";

/**
 * A record's page when the record is gone (deleted, or in another workspace):
 * what happened and the way back to its list. Used by every not-found.tsx.
 */
export function NotFoundState({ title, body, href, cta, search }: { title: string; body: string; href: string; cta: string; search?: string }) {
  return (
    <div className="mx-auto flex max-w-md flex-col items-center px-4 py-16 text-center">
      <PeekCard />
      <h1 className="mt-6 font-display text-[20px] font-semibold">{title}</h1>
      <p className="mt-1 mb-6 text-muted">{body}</p>
      <div className="flex w-full flex-col gap-2 sm:w-auto sm:flex-row sm:justify-center">
        {search && <OpenSearchButton label={search} />}
        <Link href={href} className="btn btn-primary">
          {cta}
        </Link>
      </div>
    </div>
  );
}
