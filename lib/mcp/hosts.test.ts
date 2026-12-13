import { afterEach, beforeEach, describe, it } from "node:test";
import assert from "node:assert/strict";
import { mcpAllowedHosts } from "./hosts";

const RUN_APP = "alios-web-123456789012.europe-west3.run.app";

describe("mcpAllowedHosts", () => {
  const saved = { APP_URL: process.env.APP_URL, K_SERVICE: process.env.K_SERVICE };
  beforeEach(() => {
    process.env.APP_URL = "https://alios.example.com";
    delete process.env.K_SERVICE;
  });
  afterEach(() => {
    for (const [k, v] of Object.entries(saved)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
  });

  it("always allows APP_URL's host and localhost", () => {
    const hosts = mcpAllowedHosts("alios.example.com");
    assert.ok(hosts.includes("alios.example.com"));
    assert.ok(hosts.includes("localhost"));
  });

  it("doesn't allow a run.app host outside Cloud Run", () => {
    assert.ok(!mcpAllowedHosts(RUN_APP).includes(RUN_APP));
  });

  it("allows the service's own run.app address on Cloud Run", () => {
    process.env.K_SERVICE = "alios-web";
    assert.ok(mcpAllowedHosts(RUN_APP).includes(RUN_APP));
    assert.ok(mcpAllowedHosts(`${RUN_APP}:443`).includes(RUN_APP));
    assert.ok(mcpAllowedHosts("alios-web-abc123xyz-ey.a.run.app").includes("alios-web-abc123xyz-ey.a.run.app"));
  });

  it("rejects look-alikes", () => {
    process.env.K_SERVICE = "alios-web";
    for (const host of ["alios-web.evil.com", "other-svc-123.europe-west3.run.app", "alios-web-1.run.app.evil.com", "alios-web.run.app"]) {
      assert.ok(!mcpAllowedHosts(host).includes(host), host);
    }
  });
});
