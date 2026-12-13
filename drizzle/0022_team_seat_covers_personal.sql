-- A seat on a paid Team covers its holder's personal workspace (Ali,
-- 2026-11-26): the owner and invited members don't pay for it again. Same as
-- 0019 otherwise. A personal workspace isn't locked while its owner holds a
-- seat on a team that is paid (active or grace, not deleted), nor for 7 days
-- after that team locks (period end + 3 days' grace + 7 = 10 days).
-- lib/standing.ts coversSeats()/seatShieldEnds() and lib/coverage.ts are the
-- same rule in TypeScript. Leaving, removal and deletion start the 7 days in
-- the subscription row itself (lib/coverage.ts withSeatChange).
-- It reads other workspaces' rows, so it lifts row-level security for its own
-- lookups only, as the subscription trigger does (0020).
CREATE OR REPLACE FUNCTION "workspace_locked"(ws uuid) RETURNS boolean LANGUAGE plpgsql AS $$
DECLARE
  prev text := current_setting('app.bypass_rls', true);
  result boolean;
BEGIN
  PERFORM set_config('app.bypass_rls', 'on', true);
  SELECT coalesce((
    SELECT (
        s.status = 'locked'
        OR (s.status = 'trialing' AND s.trial_ends_at IS NOT NULL AND s.trial_ends_at < now())
        OR (s.status IN ('active', 'grace') AND s.current_period_end IS NOT NULL AND s.current_period_end + interval '3 days' < now())
      )
      AND NOT (w.kind = 'personal' AND EXISTS (
        SELECT 1
        FROM public.memberships pm
        JOIN public.memberships tm ON tm.user_id = pm.user_id
        JOIN public.workspaces tw ON tw.id = tm.workspace_id
        JOIN public.subscriptions ts ON ts.workspace_id = tw.id
        WHERE pm.workspace_id = ws AND pm.role = 'owner'
          AND tw.kind = 'team' AND tw.deleted_at IS NULL
          AND ts.status IN ('active', 'grace')
          AND (ts.current_period_end IS NULL OR ts.current_period_end + interval '10 days' > now())
      ))
    FROM public.subscriptions s JOIN public.workspaces w ON w.id = s.workspace_id
    WHERE s.workspace_id = ws
  ), false) INTO result;
  PERFORM set_config('app.bypass_rls', coalesce(prev, ''), true);
  RETURN result;
END $$;
