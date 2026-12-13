// Runs AliOS against the embedded demo database on port 3310, whatever
// DATABASE_URL says in .env.local, with its own sign-in cookie.
//
//   npm run demo       production build (run `npm run build` first)
//   npm run demo:dev   live reload; builds into .next-demo so it can run
//                      next to your own `next dev` on :3000
import { spawn } from "node:child_process";
import { existsSync } from "node:fs";

const dev = process.argv.includes("--dev");

// The throwaway secrets `npm run demo:seed` made when there was no .env.local
// (a fresh clone). Variables already set in the shell win.
if (existsSync(".data/demo.env")) process.loadEnvFile(".data/demo.env");

const child = spawn("npx", ["next", dev ? "dev" : "start", "-p", "3310"], {
  stdio: "inherit",
  shell: true,
  env: {
    ...process.env,
    DATABASE_URL: "",
    SESSION_COOKIE_NAME: "alios_saas_demo_session",
    APP_URL: "http://localhost:3310",
    ...(dev ? { NEXT_DIST_DIR: ".next-demo" } : {}),
  },
});
child.on("exit", (code) => process.exit(code ?? 0));
