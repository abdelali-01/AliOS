# Maintaining AliOS

How the project is run: who decides, how issues and pull requests move, and how releases ship. Contributors don't need this to contribute ([CONTRIBUTING.md](../CONTRIBUTING.md) is enough), but it's public so they can see how decisions are made.

## Who decides

AliOS has one maintainer, Abdelali, who has the final say on what goes in (a "benevolent dictator" model, as most young projects have). Regular contributors who show good judgment over several merged PRs can be invited as reviewers for an area (`area:*` label). This page will change when there's more than one maintainer.

What gets accepted is guided by one question: **does it help a freelancer or a small studio get from lead to paid with less effort?** Features that make AliOS a general project-management or CRM tool for large companies are usually declined, however well built.

## Labels

| Label | Meaning |
|---|---|
| `needs-triage` | New, not looked at yet (set by the issue forms) |
| `bug`, `feature`, `docs` | The kind of issue |
| `needs-info` | Waiting on the author. Closed after 30 days without a reply |
| `accepted` | We want this. A PR is welcome |
| `good first issue` | Small, well described, a good way into the code |
| `help wanted` | Accepted, and the maintainer won't get to it soon |
| `wontfix` | Doesn't fit AliOS; the issue says why |
| `area:money`, `area:mcp`, `area:ui`, `area:auth`, `area:i18n`, `area:tenancy` | Which part of the app |

Create them once in a new repo with the GitHub CLI:

```bash
gh label create needs-triage --color ededed
gh label create needs-info --color fbca04
gh label create accepted --color 0e8a16
gh label create "good first issue" --color 7057ff --force
gh label create "help wanted" --color 008672 --force
gh label create wontfix --color ffffff --force
for a in money mcp ui auth i18n tenancy; do gh label create "area:$a" --color 4f46e5; done
```

## Weekly rhythm

Once a week (about an hour):

1. **Triage** everything in `needs-triage`: reproduce bugs, label, and either accept, ask for info, or decline with a reason. Every new issue gets a human reply within 7 days.
2. **Review** open PRs, oldest first. Security fixes and bugs before features.
3. **Seed** `good first issue`s: keep about five open, each with the files to look at and what "done" means.
4. **Answer** unanswered Discussions, or turn them into issues.

## Reviewing a pull request

In this order; stop at the first "no":

1. **Is it wanted?** Linked to an `accepted` issue, or a small, obvious fix.
2. **Is it safe?** Workspace scoping on every query, no secret in code or logs, roles respected for money and the vault, new routes and tools covered by `lib/isolation.test.ts`.
3. **Is it right?** CI green (lint, types, tests, build), behaviour checked on the demo, migrations new rather than edited.
4. **Does it fit?** `docs/ux-rules.md`, text through `t()`, logic in `lib/ops/`, no needless dependency.
5. **Is it simple?** Could it be smaller?

Then squash-merge, with the PR title cleaned up as the commit message (`feat:`, `fix:`, `docs:`, `chore:`), and thank the author.

Be kind and specific in reviews: say what to change and why, and link the rule. Requested changes the author can't finish can be finished by the maintainer on the same branch, with credit.

## Repository settings (once)

- **Branch protection on `main`:** require the CI checks (Lint, Types, Tests, Build) and the CLA check, one approving review, linear history (squash only), no force-push, no deletion.
- **Security:** turn on private vulnerability reporting, Dependabot alerts and secret scanning with push protection.
- **Features:** Discussions on (categories: Q&A, Ideas, Show and tell, Announcements); wiki off.
- **CLA:** the `CLA` workflow needs no setup. Signatures are stored on the `cla-signatures` branch, which must not be protected.

## Releases

- `main` must always be deployable.
- Tag releases as `v0.MINOR.PATCH` (pre-1.0: a minor version may need a manual step; say so).
- Publish with `gh release create v0.x.y --generate-notes`, then edit the notes: highlights first, then **Upgrade notes** (new required variables, manual steps), then the generated list.
- The hosted service runs tagged releases, after the migrations in the release have run.

## Security reports

Reports arrive as private GitHub advisories ([SECURITY.md](../SECURITY.md)). Reply within 3 days, fix in a private fork from the advisory, patch the hosted service first, then release and publish the advisory with credit to the reporter.

## Contributor License Agreement

Every outside contributor signs [CLA.md](../CLA.md) once. It lets the project keep offering the hosted service and change its license later. Never merge a PR whose CLA check is red. If someone won't sign, thank them and reimplement the idea independently, without copying their code.
