import "server-only";
import { notFound, redirect } from "next/navigation";
import { accessGate, type RecordKind } from "./access-requests";

/**
 * Instead of notFound() on a record page: when the record lives in another
 * team workspace, go to /access to switch or ask to join (PQA.9). Otherwise
 * the same not-found as before.
 */
export async function notFoundOrAccess(userId: string, kind: RecordKind, id: string): Promise<never> {
  if (await accessGate(userId, kind, id)) redirect(`/access/${kind}/${id}`);
  notFound();
}
