import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { createAgent } from "../src/agent.ts";
import { loadCampaign } from "../src/campaign.ts";
import * as ivr from "../src/ivr.ts";
import * as nlu from "../src/nlu.ts";
import { runCall } from "../sim/harness.ts";
import { loadScenarios } from "../sim/load.ts";

const campaign = loadCampaign();

describe("ivr", () => {
  it("detects a menu", () => {
    assert.ok(ivr.isMenu("For sales, press 1. For billing, press 2."));
    assert.ok(!ivr.isMenu("Golden Fork Kitchen, this is Mike."));
  });
  it("chooses an option", () => {
    assert.equal(ivr.chooseOption("To speak with someone, press 1.", campaign.menuGoals), "1");
  });
  it("detects a voicemail greeting", () => {
    assert.ok(ivr.isVoicemail("Please leave a message after the tone."));
    assert.ok(ivr.isVoicemail("I'm out at an event right now. Leave me your name and number and I'll call you back."));
    assert.ok(ivr.isVoicemail("I can't take your call right now. Leave your name and number."));
  });
  it("picks the goal option, not the first digit", () => {
    assert.equal(ivr.chooseOption("For billing, press 2. To speak with the office, press 3.", campaign.menuGoals), "3");
    assert.equal(ivr.chooseOption("For billing, press 2. For hours, press 4. Otherwise, please stay on the line.", campaign.menuGoals), null);
    assert.equal(ivr.chooseOption("For all other calls, press 0 to reach an operator.", campaign.menuGoals), "0");
    assert.equal(ivr.chooseOption("For sales, press two. For billing, press one.", campaign.menuGoals), "2");
    assert.equal(ivr.chooseOption("For weddings, press 2. For corporate accounts, press 1.", campaign.menuGoals), "1");
    assert.equal(ivr.chooseOption("Press 2 to speak with a representative.", campaign.menuGoals), "2");
  });
});

describe("nlu", () => {
  it("recognises refusals and callback requests", () => {
    assert.equal(nlu.intent("We're not interested, thanks."), "not_interested");
    assert.equal(nlu.intent("Please don't call us again."), "not_interested");
    assert.equal(nlu.intent("Can you call me back tomorrow morning?"), "call_later");
    assert.equal(nlu.intent("Sorry, what's the company again?"), "clarify_company");
    assert.equal(nlu.intent("No."), "not_interested");
    assert.equal(nlu.intent("Nah, thanks."), "not_interested");
    assert.equal(nlu.intent("No, we do buffets."), "answer");
    assert.equal(nlu.intent("Sometime in December we do a lot of office parties."), "answer");
    assert.equal(nlu.intent("March is our busiest season, but we could do lunch."), "answer");
    assert.equal(nlu.intent("Call me in January."), "call_later");
    assert.equal(nlu.extract("crews", "We did drop-off catering for 500 people last year."), null);
    assert.equal(nlu.extract("crews", "We do about 30 events a month."), null);
    assert.equal(nlu.extract("crews", "We've got three crews."), "We've got three crews.");
    assert.equal(nlu.extract("insurance", "What's your policy on late cancellations?"), null);
  });
  it("identifies an option by its label, stable across partial and final", () => {
    const partial = "For billing, press 2. To speak with the office, press 3.";
    const final = "Thank you for calling. For billing, press 2. To speak with the office, press 3. For hours, press 4.";
    assert.equal(ivr.pressLabel(partial, "3"), ivr.pressLabel(final, "3"));
  });
  it("extracts answers", () => {
    assert.ok(nlu.extract("insurance", "Yes, we carry liability."));
    assert.ok(nlu.extract("crews", "We've got three crews."));
    assert.equal(nlu.extract("crews", "We're in Danvers."), null);
  });
});

describe("agent", () => {
  it("pitches when a person answers", () => {
    const agent = createAgent(campaign);
    agent.handle({ type: "connected", at: 0 });
    const actions = agent.handle({ type: "speech", at: 1500, text: "Golden Fork Kitchen, this is Mike.", final: true });
    assert.equal(actions[0].type, "say");
    assert.match((actions[0] as { text: string }).text, /Larkspur Events/);
  });
  it("leaves a voicemail after the tone", () => {
    const agent = createAgent(campaign);
    agent.handle({ type: "connected", at: 0 });
    assert.deepEqual(agent.handle({ type: "speech", at: 3000, text: "Please leave a message after the tone.", final: true }), []);
    assert.deepEqual(agent.handle({ type: "tone", at: 3400 }), [{ type: "say", text: campaign.voicemail }]);
  });
  it("does not treat 'on the side' as an area", () => {
    assert.equal(nlu.extract("area", "We cater on the side."), null);
    assert.ok(nlu.extract("area", "Mostly Danvers and Peabody."));
  });
  it("goes to the closing, then goodbye, when one utterance volunteers all answers and asks what company", () => {
    const agent = createAgent(campaign);
    agent.handle({ type: "connected", at: 0 });
    const say = (text: string, at: number) => (agent.handle({ type: "speech", at, text, final: true }) as { type: string; text: string }[]);
    say("Hello, Jamie speaking.", 1000); // pitch
    // All four slots plus a clarify question in a single utterance.
    const clarify = say("Buffets, we cover Danvers and Peabody, we're insured, three crews — sorry, what's the company again?", 2000);
    assert.match(clarify[0].text, /Larkspur Events/);
    assert.match(clarify[0].text, /partner packet/);
    const bye = say("Sounds good, thanks.", 3000);
    assert.match(bye[0].text, /Have a great day/);
  });
  it("silent-pickup probe includes the automated-assistant disclosure", () => {
    const agent = createAgent(campaign);
    agent.handle({ type: "connected", at: 0 });
    const actions = agent.handle({ type: "tick", at: 3_500 });
    assert.equal(actions[0].type, "say");
    assert.match((actions[0] as { text: string }).text, /automated assistant/);
  });
  it("hangs up on a transfer that never returns", () => {
    const agent = createAgent(campaign);
    const turn = (text: string, at: number) => {
      agent.handle({ type: "speech", at, text, final: true });
      agent.handle({ type: "agent_done", at: at + 100 });
    };
    agent.handle({ type: "connected", at: 0 });
    turn("Hello, Jamie speaking.", 1_000);
    turn("Buffets and platters.", 2_000);
    turn("Hang on, let me transfer you.", 3_000);
    const actions = agent.handle({ type: "tick", at: 93_000 });
    assert.deepEqual(actions, [{ type: "hangup", reason: "transfer timeout" }]);
  });
  it("says goodbye when the closing goes unanswered", () => {
    const agent = createAgent(campaign);
    const turn = (text: string, at: number) => {
      agent.handle({ type: "speech", at, text, final: true });
      agent.handle({ type: "agent_done", at: at + 100 });
    };
    agent.handle({ type: "connected", at: 0 });
    turn("Hello, Jamie speaking.", 1_000);
    turn("Buffets and platters.", 2_000);
    turn("We cover Danvers and Peabody.", 3_000);
    turn("Yes, we carry liability.", 4_000);
    turn("Three crews.", 5_000); // -> closing, entered at 5_000
    const actions = agent.handle({ type: "tick", at: 25_000 });
    assert.equal(actions[0].type, "say");
    assert.match((actions[0] as { text: string }).text, /Have a great day/);
  });
  it("completes a straightforward call", () => {
    const [s] = loadScenarios(new URL("../scenarios/01_person_basic.json", import.meta.url).pathname);
    const r = runCall(s, createAgent(campaign));
    assert.equal(r.slotsAnswered.length, 4);
    assert.equal(r.endedBy, "agent");
  });
});
