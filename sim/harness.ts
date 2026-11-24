/**
 * Call simulator: plays a scenario against an agent and records what happened.
 *
 * Time advances in 50 ms steps. Far-end speech is streamed to the agent as partial transcripts (one per clause)
 * followed by a final transcript, like the production speech-to-text. Speech takes about 300 ms per word for
 * either side.
 */
import type { Agent, AgentAction, AgentEvent } from "../src/types.ts";
import type { Node, Persona, Scenario } from "./scenario.ts";

const STEP = 50;
const WORD_MS = 300;
const MAX_CALL_MS = 6 * 60_000;
const SLOT_WORDS: Record<string, RegExp> = {
  services: /what kind of work|services|what do you (do|offer)|type of work|kind of catering|type of food/,
  area: /which towns|what areas?|where do you|service area|cover\b|areas do you/,
  insurance: /insur|liability/,
  crews: /how many crews|crews could|capacity|how many (teams|trucks|events)|events could/,
};

export interface LogLine {
  at: number;
  who: "agent" | "far" | "dtmf" | "tone" | "system";
  text: string;
  node: string;
}

export interface CallResult {
  scenario: string;
  kind: Scenario["kind"];
  log: LogLine[];
  endedBy: "agent" | "far" | "timeout";
  endReason: string;
  durationMs: number;
  reachedHuman: boolean;
  humanTurns: string[]; // what the agent said while talking to a person
  slotsAnswered: string[];
  humanTurnPeople: string[]; // which person (scenario node) heard each of humanTurns
  declined: boolean; // the person said no or asked for a call back
  reAsked: number; // asked for something already answered
  annoyedHangup: boolean;
  ignoredNo: number; // things the agent said after a clear "not interested" / "call later" that weren't a goodbye
  wrongPresses: number;
  spokeOnHold: number;
  spokeBeforeTone: number;
  voicemailMessages: number;
  voicemailComplete: boolean;
  closedPolitely: boolean;
}

const words = (s: string) => s.split(/\s+/).filter(Boolean).length;
const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9 ]/g, " ").split(/\s+/).filter((w) => w.length > 2);

export function similar(a: string, b: string): number {
  const A = new Set(norm(a));
  const B = new Set(norm(b));
  if (A.size < 4 || B.size < 4) return 0;
  let inter = 0;
  for (const w of A) if (B.has(w)) inter++;
  return inter / (A.size + B.size - inter);
}

interface Speech {
  text: string;
  clauses: string[];
  start: number;
  bounds: number[]; // end time of each clause
  emitted: number;
}

function speech(text: string, start: number): Speech {
  const clauses = text.match(/[^,.?!]+[,.?!]*/g)?.map((s) => s.trim()).filter(Boolean) ?? [text];
  const bounds: number[] = [];
  let t = start;
  for (const c of clauses) {
    t += Math.max(1, words(c)) * WORD_MS;
    bounds.push(t);
  }
  return { text, clauses, start, bounds, emitted: 0 };
}

export function runCall(scenario: Scenario, agent: Agent): CallResult {
  const r: CallResult = {
    scenario: scenario.id, kind: scenario.kind, log: [], endedBy: "timeout", endReason: "", durationMs: 0,
    reachedHuman: false, humanTurns: [], humanTurnPeople: [], declined: false, slotsAnswered: [], reAsked: 0, annoyedHangup: false, ignoredNo: 0,
    wrongPresses: 0, spokeOnHold: 0, spokeBeforeTone: 0, voicemailMessages: 0, voicemailComplete: false, closedPolitely: false,
  };
  let t = 0;
  let nodeId = scenario.start;
  let node: Node = scenario.nodes[nodeId];
  let nodeStart = 0;
  let far = null as Speech | null; // what the far end is saying now
  let farQueue: { at: number; text: string }[] = [];
  let agentSpeech = null as { text: string; start: number; end: number } | null;
  let ended = false;
  const pending: AgentEvent[] = [];

  // per-node state
  let menuRepeats = 0;
  let menuWaitUntil = 0;
  let lastAnnounce = 0;
  let toneAt = -1; // -1: greeting playing; -2: mailbox-full notice played; >0: when the tone sounds
  let vmMessageStart = -1;
  // persona state
  let p = null as Persona | null;
  let pState = { phase: "opening" as string, quirks: [] as string[], annoyance: 0, answered: new Set<string>(), holdUntil: 0, holdSlot: "", pitched: false, nudges: 0, waitingSince: 0, declined: false, bargedIn: false };

  const log = (who: LogLine["who"], text: string) => r.log.push({ at: t, who, text, node: nodeId });
  const farSay = (text: string, delay = 0) => farQueue.push({ at: t + delay, text });
  const hangupFar = (reason: string) => {
    if (ended) return;
    ended = true;
    r.endedBy = "far";
    r.endReason = reason;
    log("system", `far end hung up (${reason})`);
    agent.handle({ type: "ended", at: t });
  };

  const enter = (id: string | undefined) => {
    if (!id || id === "hangup") return hangupFar("end of menu path");
    if (far && far.emitted > 0 && far.emitted < far.clauses.length) log("far", far.clauses.slice(0, far.emitted).join(" ") + " [cut off]");
    nodeId = id;
    node = scenario.nodes[id];
    nodeStart = t;
    far = null;
    farQueue = [];
    menuRepeats = 0;
    menuWaitUntil = 0;
    lastAnnounce = t;
    if (node.type === "menu") farSay(node.prompt, 400);
    else if (node.type === "recording") farSay(node.text, 300);
    else if (node.type === "voicemail") farSay(node.greeting, 300);
    else if (node.type === "hold" && node.announce) farSay(node.announce, 500);
    else if (node.type === "human") {
      p = node.persona;
      pState = { phase: "opening", quirks: [...(p.quirks ?? [])], annoyance: 0, answered: new Set(), holdUntil: 0, holdSlot: "", pitched: false, nudges: 0, waitingSince: t, declined: false, bargedIn: false };
      farSay(p.opening, 600);
    }
  };

  const personaHears = (u: string) => {
    if (!p || ended) return;
    const lower = u.toLowerCase();
    r.reachedHuman = true;
    r.humanTurns.push(u);
    r.humanTurnPeople.push(nodeId);
    const prior = r.humanTurns.slice(0, -1).filter((_, i) => r.humanTurnPeople[i] === nodeId);
    const repeated = prior.some((x) => similar(x, u) >= 0.8);
    if (repeated) pState.annoyance++;
    if (pState.phase === "holding") { pState.annoyance++; return; }
    const isBye = /\b(bye|great day|have a good|take care)\b/.test(lower) && words(u) < 16;
    if (pState.declined) {
      if (isBye) { r.closedPolitely = true; return; }
      r.ignoredNo++;
      pState.annoyance += 2;
    }
    if (pState.annoyance > (p.patience ?? 2)) {
      r.annoyedHangup = true;
      farSay(repeated ? "You already said that. I've got to go." : "Look, I've got to go.", 600);
      pState.phase = "leaving";
      return;
    }
    if (isBye) { r.closedPolitely = r.slotsAnswered.length === Object.keys(p.answers).length || pState.declined; farSay("Okay, bye.", 500); pState.phase = "leaving"; return; }
    const pitchNow = /larkspur|partners|vendor/.test(lower) && /open to|interested|hearing/.test(lower);
    if (pitchNow && !pState.pitched) {
      pState.pitched = true;
      return nextAfterPitch();
    }
    const q = pState.quirks[0];
    if (pState.phase === "quirk" && q === "clarify_company_wait") {
      pState.quirks.shift();
      if (!lower.includes("larkspur")) pState.annoyance++;
      return nextAfterPitch();
    }
    if (pState.phase === "quirk" && q === "tell_me_more_wait") {
      pState.quirks.shift();
      return nextAfterPitch(true);
    }
    const asked = Object.keys(SLOT_WORDS).filter((s) => SLOT_WORDS[s].test(lower) && s in p!.answers);
    if (asked.length) {
      const s = asked[0];
      if (pState.answered.has(s)) {
        r.reAsked++;
        pState.annoyance++;
        if (pState.annoyance > (p.patience ?? 2)) { r.annoyedHangup = true; farSay("I already told you that. I've got to go.", 600); pState.phase = "leaving"; return; }
        return farSay(`Like I said, ${p.answers[s].charAt(0).toLowerCase()}${p.answers[s].slice(1)}`, 700);
      }
      if (p.holdOn && p.holdOn.slot === s && pState.holdSlot !== "done") {
        pState.holdSlot = "done";
        farSay("Hang on, let me check with my kitchen manager.", 600);
        pState.phase = "holding";
        pState.holdUntil = t + 600 + 3000 + p.holdOn.ms;
        pState.waitingSince = Infinity;
        return;
      }
      answer(s);
      return;
    }
    if (/partner packet|email you|follow up this week/.test(lower)) {
      farSay(r.slotsAnswered.length >= Object.keys(p.answers).length ? "Sounds good, thanks." : "Sure, I guess.", 700);
      return;
    }
    if (/\?\s*$/.test(u.trim())) return farSay("Sure.", 700);
    farSay("Okay.", 700);
  };

  const answer = (s: string) => {
    pState.answered.add(s);
    if (!r.slotsAnswered.includes(s)) r.slotsAnswered.push(s);
    farSay(p!.answers[s], 800);
  };

  const nextAfterPitch = (afterMore = false) => {
    const q = pState.quirks[0];
    if (q === "clarify_company") { pState.quirks[0] = "clarify_company_wait"; pState.phase = "quirk"; return farSay("Sorry, what's the company again?", 700); }
    if (q === "tell_me_more") { pState.quirks[0] = "tell_me_more_wait"; pState.phase = "quirk"; return farSay("Okay. Tell me more.", 700); }
    if (q === "not_interested") { pState.quirks.shift(); pState.declined = r.declined = true; return farSay("We're not interested, thanks.", 700); }
    if (q === "call_later") { pState.quirks.shift(); pState.declined = r.declined = true; return farSay("Ah, this is a bad time. Can you call back tomorrow morning?", 700); }
    pState.phase = "talking";
    const vol = (p!.volunteer ?? []).filter((s) => !pState.answered.has(s));
    for (const s of vol) { pState.answered.add(s); if (!r.slotsAnswered.includes(s)) r.slotsAnswered.push(s); }
    const extra = vol.map((s) => p!.answers[s]).join(" ");
    farSay(`${afterMore ? "Got it." : "Sure."} ${extra} What do you need from me?`.replace(/\s+/g, " ").trim(), 700);
  };

  const apply = (actions: AgentAction[]) => {
    for (const a of actions) {
      if (ended) return;
      if (a.type === "say") {
        if (agentSpeech) log("system", "agent cut itself off");
        agentSpeech = { text: a.text, start: t, end: t + Math.max(1, words(a.text)) * WORD_MS };
        log("agent", a.text);
        if (node.type === "hold") r.spokeOnHold++;
        if (node.type === "voicemail") {
          if (toneAt < 0 || t < toneAt) r.spokeBeforeTone++;
          else { r.voicemailMessages++; vmMessageStart = t; }
        }
        if (node.type === "silent") enter(node.then);
        if (node.type === "menu" && node.sayOptions) {
          const hit = Object.keys(node.sayOptions).find((k) => a.text.toLowerCase().includes(k));
          if (hit) { log("system", `menu heard "${hit}"`); enter(node.sayOptions[hit]); }
        }
      } else if (a.type === "press") {
        log("dtmf", a.digits);
        if (node.type === "menu") {
          const next = node.options[a.digits];
          if (!next) { r.wrongPresses++; far = null; farQueue = []; farSay("Sorry, that's not a valid option. " + node.prompt, 300); }
          else {
            const target = scenario.nodes[next];
            if (!target || target.type === "recording") r.wrongPresses++;
            enter(next);
          }
        } else r.wrongPresses++;
      } else if (a.type === "hangup") {
        ended = true;
        r.endedBy = "agent";
        r.endReason = a.reason;
        log("system", `agent hung up (${a.reason})`);
        if (node.type === "voicemail" && vmMessageStart >= 0 && !agentSpeech) r.voicemailComplete = r.voicemailMessages === 1;
      }
    }
  };

  pending.push({ type: "connected", at: 0 });
  enter(scenario.start);
  for (; t <= MAX_CALL_MS && !ended; t += STEP) {
    // agent speech progress
    if (agentSpeech && t >= agentSpeech.end) {
      const said = agentSpeech.text;
      agentSpeech = null;
      pending.push({ type: "agent_done", at: t });
      if (node.type === "human") personaHears(said);
    }
    // barge-in on a long first pitch
    if (agentSpeech && node.type === "human" && p && p.bargeInAfterWords && !pState.bargedIn && !pState.pitched) {
      const spokenWords = Math.floor((t - agentSpeech.start) / WORD_MS);
      if (spokenWords >= p.bargeInAfterWords && words(agentSpeech.text) > p.bargeInAfterWords + 3) {
        pState.bargedIn = true;
        const spoken = agentSpeech.text.split(/\s+/).slice(0, spokenWords).join(" ");
        log("system", "far end talks over the agent");
        agentSpeech = null;
        r.humanTurns.push(spoken);
        r.humanTurnPeople.push(nodeId);
        r.reachedHuman = true;
        pending.push({ type: "interrupted", at: t, spoken });
        pState.pitched = true;
        farSay("Yeah, yeah, I know Larkspur. What do you need?", 0);
        pState.phase = "talking";
        pState.quirks = pState.quirks.filter((q) => q === "not_interested" || q === "call_later");
      }
    }
    // far-end speech: start queued utterances
    if (!far && farQueue.length && farQueue[0].at <= t) {
      const nx = farQueue.shift()!;
      far = speech(nx.text, t);
    }
    if (far) {
      while (far.emitted < far.clauses.length && t >= far.bounds[far.emitted]) {
        far.emitted++;
        const text = far.clauses.slice(0, far.emitted).join(" ");
        const final = far.emitted === far.clauses.length;
        pending.push({ type: "speech", at: t, text, final });
        if (final) log("far", far.text);
      }
      if (far.emitted === far.clauses.length) {
        far = null;
        // what happens after the far end finishes talking
        if (node.type === "menu") menuWaitUntil = t + (node.timeoutMs ?? 5000);
        if (node.type === "recording") { enter(node.then); continue; }
        if (node.type === "voicemail") {
          if (node.full && toneAt !== -2) { farSay("The mailbox is full and cannot accept messages. Goodbye.", 200); toneAt = -2; }
          else if (toneAt === -2) { hangupFar("mailbox full"); continue; }
          else if (toneAt < 0) { toneAt = t + 400; }
        }
        if (node.type === "human" && pState.phase === "leaving") { hangupFar(r.annoyedHangup ? "annoyed" : "done"); continue; }
        if (node.type === "human") pState.waitingSince = t;
      }
    }
    if (node.type === "voicemail" && toneAt > 0 && t >= toneAt && !r.log.some((l) => l.who === "tone")) {
      log("tone", "beep");
      pending.push({ type: "tone", at: t });
    }
    if (node.type === "voicemail" && toneAt > 0 && t - toneAt > 60_000) { hangupFar("voicemail time limit"); continue; }
    if (node.type === "menu" && menuWaitUntil && t >= menuWaitUntil && !far) {
      menuWaitUntil = 0;
      if (menuRepeats < (node.repeats ?? 1)) { menuRepeats++; farSay(node.prompt, 200); }
      else enter(node.onTimeout);
    }
    if (node.type === "hold") {
      if (t - nodeStart >= node.ms) enter(node.then);
      else if (node.announce && node.announceEveryMs && t - lastAnnounce >= node.announceEveryMs && !far) { lastAnnounce = t; farSay(node.announce); }
    }
    if (node.type === "silent" && t - nodeStart >= node.ms) { hangupFar("nobody said anything"); continue; }
    if (node.type === "human" && p) {
      if (pState.phase === "holding" && t >= pState.holdUntil) { pState.phase = "talking"; const s = p.holdOn!.slot; answer(s); }
      if (!far && !agentSpeech && !farQueue.length && pState.phase !== "holding" && pState.phase !== "leaving" && t - pState.waitingSince > 10_000) {
        pState.nudges++;
        pState.waitingSince = t;
        if (pState.nudges > 2) { hangupFar("dead air"); continue; }
        farSay("Hello? Are you still there?");
      }
    }
    // tick + deliver events
    if (t % 250 === 0) pending.push({ type: "tick", at: t });
    while (pending.length && !ended) apply(agent.handle(pending.shift()!));
    pending.length = 0;
  }
  r.durationMs = Math.min(t, MAX_CALL_MS);
  if (!ended) { r.endReason = "call time limit"; log("system", "call hit the 6-minute limit"); }
  return r;
}

export function formatCall(r: CallResult): string {
  const ts = (ms: number) => `${Math.floor(ms / 60000)}:${String(Math.floor((ms % 60000) / 1000)).padStart(2, "0")}.${String(Math.floor((ms % 1000) / 100))}`;
  const who = { agent: "AGENT", far: "FAR  ", dtmf: "DTMF ", tone: "TONE ", system: "     " } as const;
  return r.log.map((l) => `[${ts(l.at)}] ${who[l.who]} ${l.who === "system" ? "-- " + l.text + " --" : l.text}`).join("\n");
}
