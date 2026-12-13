import "server-only";
import { mkdirSync } from "node:fs";
import path from "node:path";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import type { PGlite } from "@electric-sql/pglite";
import type { Sql } from "postgres";
import * as schema from "./schema";
import type { TenantScope } from "../scope";
import { selfHosted } from "../edition";

export type DB = PostgresJsDatabase<typeof schema>;

const MIGRATIONS = path.join(process.cwd(), "drizzle");

type Client = { kind: "postgres"; sql: Sql } | { kind: "pglite"; pg: PGlite };

// Only the connection survives dev hot reloads. The Drizzle wrapper is rebuilt
// per module load, so it always knows the current schema (new tables included).
const globalForDb = globalThis as unknown as { aliosClient?: Promise<Client> };

async function openClient(): Promise<Client> {
  const url = process.env.DATABASE_URL;
  if (url) {
    const postgres = (await import("postgres")).default;
    // DB_POOL_MAX caps connections per server instance (keep max instances ×
    // this under the database's connection or pooler limit). Default 10.
    const max = Number(process.env.DB_POOL_MAX) || 10;
    return { kind: "postgres", sql: postgres(url, { prepare: false, max }) };
  }
  // No DATABASE_URL: an embedded Postgres (PGlite) stored in .data/. Tests set PGLITE_DIR=memory:// for a throwaway one.
  const { PGlite } = await import("@electric-sql/pglite");
  if (process.env.PGLITE_DIR === "memory://") return { kind: "pglite", pg: new PGlite("memory://") };
  const dir = process.env.PGLITE_DIR || path.join(process.cwd(), ".data", "pglite");
  mkdirSync(dir, { recursive: true });
  return { kind: "pglite", pg: new PGlite(dir) };
}

function client(): Promise<Client> {
  globalForDb.aliosClient ??= openClient().catch((err) => {
    globalForDb.aliosClient = undefined;
    throw err;
  });
  return globalForDb.aliosClient;
}

/* ---------------------------------------------------------------------------
 * Row-level security (docs/tenancy.md, migration 0005). Every workspace and
 * member table only shows rows whose workspace_id is the transaction's
 * app.workspace_id, so a query that forgot its filter finds nothing instead of
 * another workspace's data. db(scope) runs each query in a short transaction
 * that sets it; db("system") is for jobs that work across workspaces on
 * purpose (clean-up, a token found by its hash); plain db() sets nothing,
 * which is fine for account tables (users, sessions, memberships) and returns
 * no rows from workspace tables.
 *
 * Production connects as the tables' owner, and the tables FORCE row security,
 * so the owner is bound by it too. PGlite runs as a superuser, which always
 * bypasses RLS, so locally every query switches to the alios_app role first:
 * the demo and the tests see exactly what production would.
 * ------------------------------------------------------------------------- */

type Mode = { workspaceId: string; role: string; bypass: "" } | { workspaceId: ""; role: ""; bypass: "on" } | null;
const SETTINGS = "select set_config('app.workspace_id', $1, true), set_config('app.role', $2, true), set_config('app.bypass_rls', $3, true)";
export const APP_ROLE = "alios_app";
// A locked workspace (P5.8) can read but never write: its transactions are
// read-only, whatever route the query comes from. Runs after SETTINGS, so the
// subscription's own row-level policy lets it read the row. Self-hosted AliOS
// sells nothing and never locks (lib/edition.ts), so it skips the check.
const LOCK_CHECK = "select set_config('transaction_read_only', case when workspace_locked($1::uuid) then 'on' else 'off' end, true)";

function wrapPostgres(sql: Sql, mode: Exclude<Mode, null>): Sql {
  const prelude = (t: Pick<Sql, "unsafe">) =>
    mode.workspaceId && !selfHosted()
      ? Promise.all([t.unsafe(SETTINGS, [mode.workspaceId, mode.role, mode.bypass]), t.unsafe(LOCK_CHECK, [mode.workspaceId])])
      : t.unsafe(SETTINGS, [mode.workspaceId, mode.role, mode.bypass]);
  return new Proxy(sql, {
    get(target, prop, receiver) {
      if (prop === "unsafe") {
        return (query: string, params?: never[], opts?: never) => {
          // The setting and the query are pipelined in one transaction: one round
          // trip fewer than awaiting each (measured on Neon).
          const run = (values: boolean) =>
            target
              .begin((t) => {
                const q = t.unsafe(query, params, opts);
                return [prelude(t), values ? q.values() : q] as const;
              })
              .then((r) => r[1]);
          return { then: (ok: never, fail: never) => run(false).then(ok, fail), values: () => run(true) };
        };
      }
      if (prop === "begin") {
        return (...args: unknown[]) => {
          const cb = args.pop() as (t: Sql) => unknown;
          return (target.begin as (...a: unknown[]) => unknown)(...args, async (t: Sql) => {
            await prelude(t);
            return cb(t);
          });
        };
      }
      return Reflect.get(target, prop, receiver);
    },
  });
}

type PgTx = { query: PGlite["query"] };

function wrapPglite(pg: PGlite, mode: Mode): PGlite {
  const prelude = async (tx: PgTx) => {
    await tx.query(`set local role ${APP_ROLE}`);
    if (mode) await tx.query(SETTINGS, [mode.workspaceId, mode.role, mode.bypass]);
    if (mode?.workspaceId && !selfHosted()) await tx.query(LOCK_CHECK, [mode.workspaceId]);
  };
  return new Proxy(pg, {
    get(target, prop) {
      if (prop === "query") {
        return (query: string, params?: unknown[], options?: never) =>
          target.transaction(async (tx) => {
            await prelude(tx);
            return tx.query(query, params, options);
          });
      }
      if (prop === "transaction") {
        return <T>(cb: (tx: never) => Promise<T>) =>
          target.transaction(async (tx) => {
            await prelude(tx);
            return cb(tx as never);
          });
      }
      const v = Reflect.get(target, prop, target);
      return typeof v === "function" ? v.bind(target) : v;
    },
  });
}

/** Grants the local stand-in role what production's owner has, after migrations. */
async function prepareLocalRole(pg: PGlite) {
  await pg.exec(`
    do $$ begin
      if not exists (select 1 from pg_roles where rolname = '${APP_ROLE}') then create role ${APP_ROLE} nologin; end if;
    end $$;
    grant usage on schema public to ${APP_ROLE};
    grant all on all tables in schema public to ${APP_ROLE};
    grant all on all sequences in schema public to ${APP_ROLE};
  `);
}

let ready: Promise<Client> | undefined;

/** The connection, with migrations applied (PGlite only: production migrates on deploy). */
function prepared(): Promise<Client> {
  ready ??= (async () => {
    const c = await client();
    if (c.kind === "pglite") {
      const { drizzle } = await import("drizzle-orm/pglite");
      const { migrate } = await import("drizzle-orm/pglite/migrator");
      // Applies any new migration files; already-applied ones are skipped. A running
      // `demo:dev` re-runs this only when this module reloads (CLAUDE.md).
      await migrate(drizzle({ client: c.pg, schema }), { migrationsFolder: MIGRATIONS });
      await prepareLocalRole(c.pg);
    }
    return c;
  })().catch((err) => {
    ready = undefined;
    throw err;
  });
  return ready;
}

async function build(mode: Mode): Promise<DB> {
  const c = await prepared();
  if (c.kind === "postgres") {
    const { drizzle } = await import("drizzle-orm/postgres-js");
    return drizzle(mode ? wrapPostgres(c.sql, mode) : c.sql, { schema });
  }
  const { drizzle } = await import("drizzle-orm/pglite");
  return drizzle({ client: wrapPglite(c.pg, mode), schema }) as unknown as DB;
}

// One Drizzle instance per workspace (bounded), one for system jobs, one plain.
const instances = new Map<string, Promise<DB>>();
const MAX_INSTANCES = 500;

/**
 * The database. Pass the scope for anything touching workspace data; "system"
 * only for jobs that work across workspaces on purpose (mark them `// scoped:`).
 */
export function db(scope?: TenantScope | "system"): Promise<DB> {
  const role = scope && scope !== "system" ? (scope.role ?? "member") : "";
  const mode: Mode = scope === "system" ? { workspaceId: "", role: "", bypass: "on" } : scope ? { workspaceId: scope.workspaceId, role, bypass: "" } : null;
  const key = scope === "system" ? "system" : scope ? `ws:${scope.workspaceId}:${role}` : "plain";
  let hit = instances.get(key);
  if (!hit) {
    if (instances.size >= MAX_INSTANCES) instances.delete(instances.keys().next().value!);
    hit = build(mode).catch((err) => {
      instances.delete(key);
      throw err;
    });
    instances.set(key, hit);
  }
  return hit;
}

export { schema };
