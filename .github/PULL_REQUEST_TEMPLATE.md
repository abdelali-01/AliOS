## What and why

<!-- What does this change, and why? One change per PR. -->

Closes #

## Screenshots

<!-- For UI changes: before and after, in light and dark. Delete this section otherwise. -->

## Checklist

- [ ] The issue was accepted (or this is a small fix)
- [ ] `npm run lint`, `npm run typecheck`, `npm test` and `npm run build` pass
- [ ] Data functions use `db(scope)` and filter by `workspaceId` ([docs/tenancy.md](../docs/tenancy.md))
- [ ] New records or routes have a case in `lib/isolation.test.ts`
- [ ] UI text goes through `t()`, and new screens are in `TRANSLATED` (eslint.config.mjs)
- [ ] UI follows [docs/ux-rules.md](../docs/ux-rules.md)
- [ ] Schema changes come with a new migration (no applied migration edited)
- [ ] New test files are added to the `test` script in `package.json`
