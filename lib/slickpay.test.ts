// SlickPay's setup checks (2026-12-07): card payment failed in production with
// nothing on screen saying why (a private key was used). These pin what the
// admin's "Test SlickPay" and status banner report.
import { test } from "node:test";
import assert from "node:assert/strict";
import { checkSlickpay, setSlickpayFetchForTests, slickpaySetupProblems } from "./slickpay";

const cfg = { key: "pk_test", base: "https://slickpay.test/api/v2/" };

test("setup problems: no key, and an APP_URL SlickPay can't reach", () => {
  assert.deepEqual(slickpaySetupProblems({ SLICKPAY_KEY: "k", APP_URL: "https://alios.example.com" }), []);
  assert.deepEqual(slickpaySetupProblems({ APP_URL: "https://alios.example.com" }), ["noKey"]);
  assert.deepEqual(slickpaySetupProblems({ SLICKPAY_KEY: "k" }), ["appUrl"]);
  assert.deepEqual(slickpaySetupProblems({ SLICKPAY_KEY: "k", APP_URL: "http://localhost:3000" }), ["appUrl"]);
});

test("the connection test says when the key is refused or there's no bank account", async () => {
  const seen: { url: string; method?: string; auth?: string }[] = [];
  const reply = (status: number, body: unknown) =>
    (async (url: string | URL | Request, init?: RequestInit) => {
      seen.push({ url: String(url), method: init?.method, auth: (init?.headers as Record<string, string>).Authorization });
      return Response.json(body, { status });
    }) as typeof fetch;
  try {
    setSlickpayFetchForTests(reply(200, { data: [{ uuid: "a1", title: "Main", rib: "00799999000000000000" }] }));
    assert.deepEqual(await checkSlickpay(cfg), { ok: true });
    assert.deepEqual(seen[0], { url: "https://slickpay.test/api/v2/users/accounts", method: "GET", auth: "Bearer pk_test" });

    // What production had: a working key, no bank account, and a 500 on every invoice.
    setSlickpayFetchForTests(reply(200, { data: [] }));
    const none = await checkSlickpay(cfg);
    assert.equal(!none.ok && none.reason, "noAccount");

    setSlickpayFetchForTests(reply(401, { message: "Unauthenticated." }));
    const refused = await checkSlickpay(cfg);
    assert.equal(!refused.ok && refused.reason, "badKey");

    setSlickpayFetchForTests(reply(500, { message: "Server Error" }));
    const down = await checkSlickpay(cfg);
    assert.equal(!down.ok && down.reason, "other");
    assert.match(!down.ok ? down.message : "", /500: Server Error/);
  } finally {
    setSlickpayFetchForTests(null);
  }
});
