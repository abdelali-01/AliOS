import { test } from "node:test";
import assert from "node:assert/strict";
import { clientIp, proxiedIp } from "./request-info";

test("behind one proxy, a forged left-hand entry doesn't change the address", () => {
  assert.equal(clientIp("6.6.6.6, 203.0.113.9", 1), "203.0.113.9");
  assert.equal(clientIp("203.0.113.9", 1), "203.0.113.9");
});

test("behind two proxies, the second entry from the end is the client", () => {
  assert.equal(clientIp("6.6.6.6, 203.0.113.9, 10.0.0.1", 2), "203.0.113.9");
});

test("with no proxy the header is ignored", () => {
  assert.equal(clientIp("6.6.6.6", 0), null);
});

test("fewer entries than proxies, or no header, doesn't crash", () => {
  assert.equal(clientIp("203.0.113.9", 2), "203.0.113.9");
  assert.equal(clientIp(null, 1), null);
  assert.equal(clientIp(" , ", 1), null);
});

// Behind the Cloudflare Worker (cloudflare/proxy), the visitor's address comes
// in x-alios-client-ip and is believed only with the shared secret.
const h = (o: Record<string, string>) => ({ get: (n: string) => o[n] ?? null });

test("the Worker's client address is used when the secret matches", () => {
  assert.equal(proxiedIp(h({ "x-alios-proxy-secret": "s3cret", "x-alios-client-ip": "203.0.113.9" }), "s3cret"), "203.0.113.9");
});

test("a wrong or missing secret, or no secret configured, ignores the header", () => {
  assert.equal(proxiedIp(h({ "x-alios-proxy-secret": "guess", "x-alios-client-ip": "6.6.6.6" }), "s3cret"), null);
  assert.equal(proxiedIp(h({ "x-alios-client-ip": "6.6.6.6" }), "s3cret"), null);
  assert.equal(proxiedIp(h({ "x-alios-proxy-secret": "", "x-alios-client-ip": "6.6.6.6" }), ""), null);
  assert.equal(proxiedIp(h({ "x-alios-proxy-secret": "s3cret", "x-alios-client-ip": "6.6.6.6" }), undefined), null);
});
