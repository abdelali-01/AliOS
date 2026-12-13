import { test } from "node:test";
import assert from "node:assert/strict";
import { clientLabelFor, parseScopes } from "./scopes";

test("no scope asked means read only; the old alios scope still means read and write", () => {
  assert.deepEqual(parseScopes(""), ["read"]);
  assert.deepEqual(parseScopes(null), ["read"]);
  assert.deepEqual(parseScopes("alios"), ["read", "write"]);
});

test("read is always granted, and delete brings write with it", () => {
  assert.deepEqual(parseScopes("write"), ["read", "write"]);
  assert.deepEqual(parseScopes(["read"]), ["read"]);
  assert.deepEqual(parseScopes("delete"), ["read", "write", "delete"]);
  assert.deepEqual(parseScopes("read openid admin"), ["read"]);
});

test("the assistant is named from where it returns after consent", () => {
  assert.equal(clientLabelFor(["https://chatgpt.com/connector_platform_oauth_redirect"]), "ChatGPT");
  assert.equal(clientLabelFor(["https://claude.ai/api/mcp/auth_callback"]), "Claude");
  assert.equal(clientLabelFor(["http://localhost:6274/oauth/callback"]), "Local app");
});
