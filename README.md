<div align="center">

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="public/logo/alios-logo-white.svg">
  <img src="public/logo/alios-logo.svg" alt="AliOS" height="56">
</picture>

### Leads, clients and money. One place, yours.

The open-source workspace for freelancers and small studios.<br>
Follow up leads, run projects, send invoices, see what's paid, and let Claude or ChatGPT work in it with you.

[![License: AGPL-3.0](https://img.shields.io/badge/license-AGPL--3.0-4f46e5)](LICENSE)
[![CI](https://github.com/abdelali-01/AliOS/actions/workflows/ci.yml/badge.svg)](https://github.com/abdelali-01/AliOS/actions/workflows/ci.yml)
[![Discussions](https://img.shields.io/github/discussions/abdelali-01/AliOS?color=4f46e5)](https://github.com/abdelali-01/AliOS/discussions)

[**Try it hosted**](https://alios.abdelalidev.com) · [Run it in 60 seconds](#quick-start) · [Self-host](docs/self-hosting.md) · [Contribute](CONTRIBUTING.md)

<br>

<img src=".github/assets/hero.jpg" alt="AliOS Home: what needs you now, today's meetings and tasks, and the setup guide, with Oli in the corner" width="100%">

</div>

## Why AliOS

Most freelancers run their business across five tools: a CRM they never open, a to-do app, a spreadsheet of invoices, a notes app and their inbox. AliOS puts the whole loop in one calm place: **lead → project → invoice → paid**. Every screen answers the same question: *what needs me today?*

It's built for one person first, and grows into a small team when you invite people. You can use the hosted version, or run it on your own server. Your data, your rules.

## Features

<table>
<tr>
<td width="50%" valign="top">

**Pipeline that follows up for you**<br>
Leads move through your own stages. AliOS tells you who to follow up today and what you last said.

<img src=".github/assets/pipeline-dark.jpg" alt="Pipeline board">

</td>
<td width="50%" valign="top">

**Money you can trust**<br>
Invoices that know when they're paid and when they're late, payments, expenses and a forecast of what's coming in.

<img src=".github/assets/money.jpg" alt="Money overview">

</td>
</tr>
<tr>
<td valign="top">

**Projects, tasks and your day**<br>
Clients, projects with stages and rules, tasks assigned across the team, and a Today page that orders it all.

<img src=".github/assets/project.jpg" alt="Project page">

</td>
<td valign="top">

**Documents that write themselves**<br>
Proposals, contracts and invoices from templates (EN and FR) with variables, a rich editor and print-ready PDFs.

<img src=".github/assets/document.jpg" alt="Document editor">

</td>
</tr>
<tr>
<td valign="top">

**Plan and Focus**<br>
Weekly goals, decisions and reviews. A focus timer with ambient sound (rain, forest, café) that logs your time.

<img src=".github/assets/focus.jpg" alt="Focus mode">

</td>
<td valign="top">

**Your AI works inside it**<br>
Connect Claude or ChatGPT over MCP. Choose read, write or delete. Every change it makes is listed, and one click undoes it.

<img src=".github/assets/ai.jpg" alt="AI connections: one URL for Claude or ChatGPT, with scopes">

</td>
</tr>
</table>

**Also inside:** an encrypted vault for client logins · a content studio for posts and scripts · an inbox with rules · teams with owner, admin and member roles · Google sign-in and Calendar · your own S3 or R2 bucket for files · data export.

**Secure by default:** two-factor sign-in, passkeys, recovery codes, AES-256-GCM encryption for secrets at rest, and row-level security that keeps every workspace apart.

<details>
<summary><b>More screenshots</b> (light and dark)</summary>
<br>

| Light | Dark |
|---|---|
| <img src=".github/assets/today-light.jpg" alt="Today, light"> | <img src=".github/assets/today-dark.jpg" alt="Today, dark"> |
| <img src=".github/assets/pipeline-light.jpg" alt="Pipeline, light"> | <img src=".github/assets/pipeline-dark.jpg" alt="Pipeline, dark"> |

</details>

## Quick start

You need **Node.js 24**. No database to install: AliOS runs on an embedded Postgres ([PGlite](https://pglite.dev)) when `DATABASE_URL` is empty.

```bash
git clone https://github.com/abdelali-01/AliOS.git
cd alios
npm install

npm run demo:seed               # a workspace full of sample leads, projects, invoices and documents
npm run build && npm run demo   # http://localhost:3310
```

Open **http://localhost:3310** and sign in with the email and password from `.data/demo-account.txt`. AliOS always asks for a two-factor code: get the current one with `npm run demo:code`.

To develop instead, copy `.env.example` to `.env.local`, fill in the three required values, and run `npm run dev` (port 3000).

## Self-hosting

AliOS is one Next.js server and a Postgres database (Neon, Supabase, RDS or your own).

```bash
docker build --target runner -t alios .
docker run -p 8080:8080 \
  -e APP_URL=https://alios.example.com \
  -e SESSION_PASSWORD=... \
  -e APP_ENCRYPTION_KEY=... \
  -e DATABASE_URL=postgres://... \
  alios
```

Your own server has no trial and no limits: plans only exist on the hosted service. Mail, Google and file storage are optional, and each one turns itself off when its keys are missing. The full guide covers migrations, backups and upgrades, and explains why `APP_ENCRYPTION_KEY` must never change: **[docs/self-hosting.md](docs/self-hosting.md)**.

## Hosted AliOS

Don't want to run a server? **[alios.abdelalidev.com](https://alios.abdelalidev.com)** runs it for you, with backups, email and updates handled. It's the same code you see here, and it's what pays for the project.

## Built with

[Next.js 16](https://nextjs.org) · React 19 · TypeScript · Postgres ([Neon](https://neon.tech) or [PGlite](https://pglite.dev)) · [Drizzle ORM](https://orm.drizzle.team) · [Tiptap](https://tiptap.dev) · [react-pdf](https://react-pdf.org) · [MCP SDK](https://modelcontextprotocol.io) · SimpleWebAuthn

## How it's put together

- `app/`: routes. `(app)` is the signed-in app, `(auth)` sign-in, `(print)` the PDF pages, `api/` the JSON, cron and MCP endpoints.
- `lib/ops/`: the operations (create a lead, log a payment…). The app's server actions **and** the AI tools both call them, so rules and activity logs behave the same either way.
- `lib/db/`: the Drizzle schema and migrations. Every workspace table is scoped and protected by Postgres row-level security.
- `lib/mcp/tools/`: the MCP tools the AI assistants see.

Read more in [docs/architecture.md](docs/architecture.md), [docs/tenancy.md](docs/tenancy.md) and [docs/ai-assistants.md](docs/ai-assistants.md).

## Contributing

Contributions are welcome, from typo fixes to whole features. Start with **[CONTRIBUTING.md](CONTRIBUTING.md)**: it explains how to set up, the few rules the code keeps (workspace scoping, translated UI text, the UX rules) and how pull requests are reviewed.

Looking for a first task? See the [good first issues](https://github.com/abdelali-01/AliOS/issues?q=is%3Aopen+label%3A%22good+first+issue%22).

## Community and support

- **Questions and ideas:** [GitHub Discussions](https://github.com/abdelali-01/AliOS/discussions)
- **Bugs:** [open an issue](https://github.com/abdelali-01/AliOS/issues/new/choose)
- **Security problems:** please don't open an issue. Follow [SECURITY.md](SECURITY.md).

## License

AliOS is free software under the [GNU Affero General Public License v3.0](LICENSE). If you run a modified version for other people, you must share your changes under the same license.

The **AliOS** name, the face logo and Oli the mascot are trademarks and aren't covered by the code license. Forks are welcome, but they need their own name and logo. See [TRADEMARK.md](TRADEMARK.md).
