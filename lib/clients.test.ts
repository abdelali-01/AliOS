import { test } from "node:test";
import assert from "node:assert/strict";
import { clientKey, clientName } from "./clients";

test("a client goes by its company, else its contact, else the deal's name", () => {
  assert.equal(clientName({ company: "Le Jardin", contactName: "Karim", title: "Restaurant website" }), "Le Jardin");
  assert.equal(clientName({ company: "", contactName: "Karim Benali", title: "Restaurant website" }), "Karim Benali");
  assert.equal(clientName({ company: null, contactName: null, title: "Landing page for a gym" }), "Landing page for a gym");
});

test("the same client matches however it was typed", () => {
  const a = clientKey({ company: "Le Jardin" });
  assert.equal(clientKey({ company: "  le   JARDIN " }), a);
  assert.notEqual(clientKey({ company: "Le Jardin 2" }), a);
  // Two jobs for one company share a client, whatever their names.
  assert.equal(clientKey({ company: "Le Jardin", title: "Restaurant website" }), clientKey({ company: "le jardin", title: "Menu app" }));
});

import { jobFromDeal } from "./clients";

const emptyProject = { deadline: null, repoUrl: null, prodUrl: null, description: null, price: null, budget: null, currency: "DZD", stagingUrl: null, stack: null, hosting: null, domain: null, domainRenewal: null, techNotes: null };
const deal = { deadline: "2026-12-15", repoUrl: "https://git.test/r", prodUrl: null, description: "", idea: "A showcase site", budgetMin: 100000, budgetMax: 120000, currency: "DZD", stagingUrl: null, stack: "Next.js", hosting: null, domain: null, domainRenewal: null, techNotes: null };

test("a job starts with what its deal said, and only where it has nothing", () => {
  const patch = jobFromDeal(emptyProject, deal);
  assert.equal(patch.deadline, "2026-12-15");
  assert.equal(patch.repoUrl, "https://git.test/r");
  assert.equal(patch.description, "A showcase site");
  assert.equal(patch.price, 120000);
  assert.equal(patch.stack, "Next.js");
  assert.equal("prodUrl" in patch, false);
  // What the project already has stays.
  const own = jobFromDeal({ ...emptyProject, deadline: "2026-11-01", repoUrl: "https://mine.test", price: 90000 }, deal);
  assert.equal("deadline" in own, false);
  assert.equal("repoUrl" in own, false);
  assert.equal("price" in own, false);
});

test("a price never lands in the wrong currency", () => {
  const eur = { ...deal, currency: "EUR", budgetMax: 900 };
  // No spending limit: the project takes the deal's currency.
  assert.deepEqual([jobFromDeal(emptyProject, eur).price, jobFromDeal(emptyProject, eur).currency], [900, "EUR"]);
  // A spending limit in DZD stays in DZD, so the price waits to be entered.
  const capped = jobFromDeal({ ...emptyProject, budget: 50000 }, eur);
  assert.equal("price" in capped, false);
  assert.equal("currency" in capped, false);
});
