# Security policy

AliOS holds people's client data, invoices and passwords, so security reports get priority over everything else.

## Reporting a vulnerability

**Please don't open a public issue.** Report it privately through GitHub:
[Report a vulnerability](https://github.com/abdelali-01/AliOS/security/advisories/new).

Please include:

- what an attacker can do, and what they need first (an account? a member role? nothing?)
- steps or a small proof of concept
- the version or commit, and whether you tested self-hosted or the hosted service

## What to expect

| When | What |
|---|---|
| 3 days | We confirm we've received it |
| 7 days | We tell you whether we can reproduce it, and how serious we think it is |
| 90 days at most | A fix is released. The hosted service is patched first, then a release and a GitHub advisory follow |

We credit you in the advisory unless you'd rather stay anonymous.

## Supported versions

Only the latest release and `main` get security fixes. If you self-host, keep up with releases.

## In scope

Especially welcome:
- one workspace reading or changing another workspace's data (tenancy, row-level security)
- getting around two-factor sign-in, passkeys, sessions or recovery codes
- an AI token or MCP connection doing more than its scopes allow
- reading vault secrets or other encrypted fields
- XSS, CSRF, SSRF or injection anywhere in the app

## Please don't

- test against other people's accounts or data on the hosted service; create your own accounts
- run denial-of-service or load tests against the hosted service
- use social engineering or physical attacks
