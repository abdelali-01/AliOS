-- P5.8: whether a workspace is locked, in one place the database can use.
-- Locked once its trial is over, or 3 days (the grace period) after its paid
-- period ends, or when billing marks it locked. lib/standing.ts isLockedOut()
-- is the same rule in TypeScript; lib/lockout.test.ts checks they agree.
-- Every query in a locked workspace runs in a read-only transaction
-- (lib/db/index.ts), so nothing in it can change until it pays.
CREATE OR REPLACE FUNCTION "workspace_locked"(ws uuid) RETURNS boolean LANGUAGE sql STABLE AS $$
  SELECT coalesce((
    SELECT s.status = 'locked'
      OR (s.status = 'trialing' AND s.trial_ends_at IS NOT NULL AND s.trial_ends_at < now())
      OR (s.status IN ('active', 'grace') AND s.current_period_end IS NOT NULL AND s.current_period_end + interval '3 days' < now())
    FROM public.subscriptions s WHERE s.workspace_id = ws
  ), false)
$$;
