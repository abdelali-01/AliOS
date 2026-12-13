// Oli's scenes (2026-12-06): which one plays, and when it may play again.
import { test } from "node:test";
import assert from "node:assert/strict";
import { applyOutcome, pickScene, suggestionsResting, type SceneCtx, type SceneState } from "./scenes";

const now = new Date("2026-12-06T10:00:00Z");
const daysAgo = (n: number) => new Date(now.getTime() - n * 86_400_000).toISOString();

/** Someone with nothing to suggest. */
const quiet: SceneCtx = {
  daysActive: 10,
  calm: false,
  partnerTotal: null,
  offer: null,
  secure: { totp: true, passkeys: 0, google: false, password: true },
  usage: { limit: "projects", pct: 0.2 },
  canGrow: true,
  canManage: true,
  claude: true,
  calendar: true,
  invited: 2,
  daysSinceFeedback: 5,
};
const ctx = (patch: Partial<SceneCtx>): SceneCtx => ({ ...quiet, ...patch });

test("nothing to say: no scene", () => {
  assert.equal(pickScene(quiet, {}, now), null);
});

test("celebrations come first, then secure, limit, connect, invite", () => {
  const all = ctx({
    partnerTotal: 30,
    offer: { id: "o1", text: "+3 months", source: "Sara" },
    secure: { totp: false, passkeys: 0, google: false, password: true },
    usage: { limit: "projects", pct: 0.9 },
    claude: false,
    invited: 0,
  });
  assert.equal(pickScene(all, {}, now), "partner");
  assert.equal(pickScene({ ...all, partnerTotal: null }, {}, now), "offer");
  assert.equal(pickScene({ ...all, partnerTotal: null, offer: null }, {}, now), "secure");
  assert.equal(pickScene({ ...all, partnerTotal: null, offer: null, secure: quiet.secure }, {}, now), "limit");
  assert.equal(pickScene({ ...all, partnerTotal: null, offer: null, secure: quiet.secure, usage: null }, {}, now), "connect");
  assert.equal(pickScene({ ...all, partnerTotal: null, offer: null, secure: quiet.secure, usage: null, claude: true }, {}, now), "invite");
});

test("calm mode lets only celebrations through", () => {
  assert.equal(pickScene(ctx({ calm: true, invited: 0 }), {}, now), null);
  assert.equal(pickScene(ctx({ calm: true, partnerTotal: 20 }), {}, now), "partner");
});

test("suggestions are 3 days apart; celebrations don't wait", () => {
  const state: SceneState = { secure: { shown: [daysAgo(2)], snoozedUntil: daysAgo(-5) } };
  assert.equal(pickScene(ctx({ invited: 0 }), state, now), null, "another suggestion 2 days ago");
  assert.equal(pickScene(ctx({ invited: 0 }), { secure: { shown: [daysAgo(3)], never: true } }, now), "invite");
  assert.equal(pickScene(ctx({ partnerTotal: 10 }), state, now), "partner");
});

test("not now waits a week; never is for good; done is done", () => {
  const insecure = ctx({ secure: { totp: false, passkeys: 0, google: true, password: false } });
  const snoozed = applyOutcome({}, "secure", "snooze", now);
  assert.equal(snoozed.secure!.snoozedUntil, new Date(now.getTime() + 7 * 86_400_000).toISOString());
  assert.deepEqual(snoozed.secure!.shown, [now.toISOString()], "snoozing counts as shown");
  assert.equal(pickScene(insecure, snoozed, new Date(now.getTime() + 6 * 86_400_000)), null);
  // After the snooze, the 14-day cooldown from that showing still holds; after both, it's back.
  assert.equal(pickScene(insecure, snoozed, new Date(now.getTime() + 15 * 86_400_000)), "secure");
  assert.equal(pickScene(insecure, applyOutcome({}, "secure", "never", now), new Date(now.getTime() + 400 * 86_400_000)), null);
  assert.equal(pickScene(insecure, applyOutcome({}, "secure", "done", now), new Date(now.getTime() + 400 * 86_400_000)), null);
});

test("a suggestion shown in the last 14 days waits", () => {
  const state: SceneState = { invite: { shown: [daysAgo(10)] } };
  assert.equal(pickScene(ctx({ invited: 0 }), state, now), null);
  assert.equal(pickScene(ctx({ invited: 0 }), { invite: { shown: [daysAgo(14)] } }, now), "invite");
});

test("who each suggestion is for", () => {
  assert.equal(pickScene(ctx({ secure: { totp: false, passkeys: 1, google: true, password: false } }), {}, now), null, "a passkey is enough");
  assert.equal(pickScene(ctx({ secure: { totp: false, passkeys: 0, google: false, password: true }, daysActive: 0 }), {}, now), null, "not on day one");
  assert.equal(pickScene(ctx({ usage: { limit: "storage", pct: 0.79 } }), {}, now), null);
  assert.equal(pickScene(ctx({ usage: { limit: "storage", pct: 0.8 } }), {}, now), "limit");
  assert.equal(pickScene(ctx({ usage: { limit: "storage", pct: 0.95 }, canManage: false }), {}, now), null, "members can't change the plan");
  assert.equal(pickScene(ctx({ calendar: null }), {}, now), null, "calendar not offered, Claude connected");
  assert.equal(pickScene(ctx({ calendar: false, daysActive: 1 }), {}, now), null, "connect waits for day 2");
  assert.equal(pickScene(ctx({ calendar: false }), {}, now), "connect");
  assert.equal(pickScene(ctx({ invited: 0, daysActive: 2 }), {}, now), null, "invite waits for day 3");
});

test("shown keeps the last 5 times", () => {
  let s: SceneState = {};
  for (let i = 0; i < 7; i++) s = applyOutcome(s, "invite", "shown", new Date(now.getTime() + i * 1000));
  assert.equal(s.invite!.shown!.length, 5);
  assert.equal(s.invite!.shown![4], new Date(now.getTime() + 6000).toISOString());
});

test("the limit scene only shows when there's a bigger plan to move to", () => {
  assert.equal(pickScene(ctx({ usage: { limit: "storage", pct: 0.9 }, canGrow: false }), {}, now), null);
});

test("suggestions rest for 3 days after one was shown, or in calm mode", () => {
  assert.equal(suggestionsResting({}, false, now), false);
  assert.equal(suggestionsResting({}, true, now), true);
  assert.equal(suggestionsResting({ invite: { shown: [daysAgo(2)] } }, false, now), true);
  assert.equal(suggestionsResting({ invite: { shown: [daysAgo(3)] } }, false, now), false);
});

test("feedback: from day 3, then a month after the last feedback, after every other suggestion", () => {
  const never = ctx({ daysSinceFeedback: null });
  assert.equal(pickScene({ ...never, daysActive: 2 }, {}, now), null, "too new");
  assert.equal(pickScene({ ...never, daysActive: 3 }, {}, now), "feedback");
  assert.equal(pickScene(ctx({ daysSinceFeedback: 29 }), {}, now), null, "sent 29 days ago");
  assert.equal(pickScene(ctx({ daysSinceFeedback: 30 }), {}, now), "feedback");
  assert.equal(pickScene({ ...never, invited: 0 }, {}, now), "invite", "the others come first");
  assert.equal(pickScene({ ...never, calm: true }, {}, now), null, "calm mode");
  assert.equal(pickScene(never, { invite: { shown: [daysAgo(1)] } }, now), null, "3 days after another suggestion");
  assert.equal(pickScene(never, applyOutcome({}, "feedback", "snooze", now), new Date(now.getTime() + 6 * 86_400_000)), null, "not now waits a week");
  assert.equal(pickScene(never, applyOutcome({}, "feedback", "never", now), new Date(now.getTime() + 60 * 86_400_000)), null, "never is for good");
});
