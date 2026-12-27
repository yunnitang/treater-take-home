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
  });
});

describe("nlu", () => {
  it("recognises refusals and callback requests", () => {
    assert.equal(nlu.intent("We're not interested, thanks."), "not_interested");
    assert.equal(nlu.intent("Please don't call us again."), "not_interested");
    assert.equal(nlu.intent("Can you call me back tomorrow morning?"), "call_later");
    assert.equal(nlu.intent("Sorry, what's the company again?"), "clarify_company");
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
  it("completes a straightforward call", () => {
    const [s] = loadScenarios(new URL("../scenarios/01_person_basic.json", import.meta.url).pathname);
    const r = runCall(s, createAgent(campaign));
    assert.equal(r.slotsAnswered.length, 4);
    assert.equal(r.endedBy, "agent");
  });
});
