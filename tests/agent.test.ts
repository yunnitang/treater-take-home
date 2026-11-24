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
  });
});

describe("nlu", () => {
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
