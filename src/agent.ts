/**
 * The outbound call agent: decides what to say, when to listen, and how to get through phone menus.
 *
 * Scripted path only. Key behaviours: never talk over menus/hold/voicemail,
 * match menu options to the goal instead of pressing the first digit, keep
 * talking through interruptions and transfers without repeating lines, and
 * respect a clear no or callback request immediately.
 */
import * as ivr from "./ivr.ts";
import * as nlu from "./nlu.ts";
import type { Agent, AgentAction, AgentEvent, Campaign } from "./types.ts";

const REPROMPT_MS = 12_000; // one gentle re-ask, well after a person would normally answer
const DEAD_AIR_MS = 60_000; // last resort in conversation only (not menus / hold / silence)
const HOLD_TIMEOUT_MS = 180_000; // a hold queue that never connects must not occupy the line forever
const TRANSFER_TIMEOUT_MS = 90_000; // a transfer to a dead/silent line must not hang forever
const CLOSING_TIMEOUT_MS = 20_000; // silence after the closing: say goodbye instead of waiting

type Mode = "connecting" | "menu" | "hold" | "conversation" | "voicemail" | "closing" | "done";

export class CallAgent implements Agent {
  private c: Campaign;
  private mode: Mode = "connecting";
  private speaking = false;
  private lastActivity = 0;
  private answered = new Set<string>();
  private askedCurrent: string | null = null; // slot whose question is currently outstanding
  private awaitingPitch = false;
  private awaiting = false; // waiting for any answer (pitch or question)
  private holding = false; // person said "hang on" / transferring: stay silent
  private interrupted = false; // far end talked over us; next final is a continuation, not a repeat
  private interruptedWasPitch = false;
  private reprompted = false;
  private voicemailSaid = false;
  private fullMailbox = false;
  private probed = false; // silent-pickup probe sent
  private clarified = false; // already gave a short "tell me more" answer once
  private lastEventAt = 0;
  private holdSince: number | null = null;
  private holdingSince: number | null = null;
  private closingSince: number | null = null;
  private attempted: { digit: string; label: string }[] = []; // digits already tried, keyed by option label
  private menuSpokenFor = new Map<string, Set<string>>(); // voice-menu prompt -> words already said
  slots: Record<string, string> = {};

  constructor(campaign: Campaign) {
    this.c = campaign;
  }

  handle(e: AgentEvent): AgentAction[] {
    this.lastEventAt = e.at;
    switch (e.type) {
      case "connected":
        this.lastActivity = e.at;
        return [];
      case "speech":
        this.lastActivity = e.at;
        if (!e.final) {
          // Act on a partial only once a goal option is visible; never press the first digit blindly.
          if (this.mode === "connecting" || this.mode === "menu") {
            if (ivr.isVoicemail(e.text)) { this.mode = "voicemail"; return []; }
            if (ivr.isMenu(e.text)) return this.navigatePartial(e.text);
            if (ivr.isHold(e.text)) { this.mode = "hold"; this.holdSince = e.at; return []; }
          }
          return [];
        }
        return this.onFinal(e.text);
      case "tone":
        // Only ever talk into voicemail, and only after the tone, exactly once.
        if ((this.mode === "voicemail" || this.mode === "connecting" || this.mode === "menu") && !this.fullMailbox && !this.voicemailSaid) {
          this.mode = "voicemail";
          this.voicemailSaid = true;
          return this.say(this.c.voicemail);
        }
        return [];
      case "agent_done":
        this.speaking = false;
        this.lastActivity = e.at;
        if (this.mode === "voicemail" || this.mode === "done") return [{ type: "hangup", reason: "finished" }];
        return [];
      case "interrupted":
        this.speaking = false;
        this.interrupted = true;
        this.interruptedWasPitch = this.awaitingPitch;
        return [];
      case "tick":
        return this.onTick(e.at);
      case "ended":
        this.mode = "done";
        return [];
    }
  }

  private say(text: string): AgentAction[] {
    this.speaking = true;
    return [{ type: "say", text }];
  }

  private tryPress(prompt: string, digit: string): AgentAction[] {
    this.attempted.push({ digit, label: ivr.pressLabel(prompt, digit) });
    this.mode = "menu";
    return [{ type: "press", digits: digit }];
  }

  /** Digits already tried for an option whose label appears in this (partial or final) prompt. */
  private excludeFor(menu: string): string[] {
    const lower = menu.toLowerCase();
    return this.attempted.filter((a) => a.label && lower.includes(a.label)).map((a) => a.digit);
  }

  private navigatePartial(menu: string): AgentAction[] {
    const digit = ivr.chooseOption(menu, this.c.menuGoals, this.excludeFor(menu));
    // chooseOption only returns a goal (or 0) match; a non-goal-only partial returns null.
    return digit ? this.tryPress(menu, digit) : [];
  }

  private navigateFinal(menu: string): AgentAction[] {
    const digit = ivr.chooseOption(menu, this.c.menuGoals, this.excludeFor(menu));
    if (digit) return this.tryPress(menu, digit);
    if (ivr.isVoiceMenu(menu)) {
      const said = this.menuSpokenFor.get(menu) ?? new Set<string>();
      const word = ivr.chooseSayWord(menu, this.c.menuGoals, said);
      if (word) {
        said.add(word);
        this.menuSpokenFor.set(menu, said);
        this.mode = "menu";
        return this.say(word);
      }
    }
    this.mode = "menu"; // stay on the line: the menu will time out / go to hold
    return [];
  }

  private onTick(at: number): AgentAction[] {
    if (this.speaking || this.mode === "done" || this.mode === "voicemail") return [];
    if (this.mode === "hold" && this.holdSince !== null && at - this.holdSince >= HOLD_TIMEOUT_MS) {
      this.mode = "done";
      return [{ type: "hangup", reason: "hold timeout" }];
    }
    if (this.holding && this.holdingSince !== null && at - this.holdingSince >= TRANSFER_TIMEOUT_MS) {
      this.mode = "done";
      return [{ type: "hangup", reason: "transfer timeout" }];
    }
    if (this.mode === "closing" && this.closingSince !== null && at - this.closingSince >= CLOSING_TIMEOUT_MS) {
      this.mode = "done";
      return this.say(this.c.goodbye);
    }
    if (this.mode === "connecting" && !this.probed && at - this.lastActivity >= 3_500) {
      // Silent pickup: nobody speaks until the agent does, and the line drops
      // after a few seconds of silence. Probe with a short greeting; a menu,
      // voicemail or hold will have spoken (and reset lastActivity) by then.
      this.probed = true;
      this.lastActivity = at;
      return this.say(`Hello, this is Riley, an automated assistant from ${this.c.company}.`);
    }
    // Menus, hold queues and silent pickups: never hang up or talk on silence.
    if (this.mode !== "conversation" && this.mode !== "closing") return [];
    if (this.mode === "closing" || this.holding) return [];
    const quiet = at - this.lastActivity;
    if (this.awaiting && quiet >= REPROMPT_MS && !this.reprompted) {
      this.reprompted = true;
      this.lastActivity = at;
      if (this.awaitingPitch) return this.say("Are you open to hearing about catering partners for corporate events?");
      const q = this.c.questions.find((x) => x.slot === this.askedCurrent);
      return q ? this.say(q.text) : [];
    }
    if (quiet >= DEAD_AIR_MS) {
      this.mode = "done";
      return [{ type: "hangup", reason: "no response" }];
    }
    return [];
  }

  /** Next unanswered question, or the closing when all four slots are answered. */
  private nextLine(): AgentAction[] {
    const q = this.c.questions.find((x) => !this.answered.has(x.slot));
    this.awaiting = true;
    this.reprompted = false;
    if (!q) {
      this.mode = "closing";
      this.closingSince = this.lastEventAt;
      this.awaiting = false;
      this.askedCurrent = null;
      return this.say(this.c.closing);
    }
    this.askedCurrent = q.slot;
    return this.say(`Got it, thanks! ${q.text}`);
  }

  /** Short clarifying reply plus the next unanswered question — or the closing, properly entered. */
  private clarifyReply(prefix: string): AgentAction[] {
    const q = this.c.questions.find((x) => !this.answered.has(x.slot));
    if (!q) {
      this.mode = "closing";
      this.closingSince = this.lastEventAt;
      this.awaiting = false;
      this.askedCurrent = null;
      return this.say(prefix + this.c.closing);
    }
    this.askedCurrent = q.slot;
    this.awaiting = true;
    this.reprompted = false;
    return this.say(prefix + q.text);
  }

  private absorb(text: string, excludeSlot?: string | null): void {
    for (const [slot, value] of Object.entries(nlu.extractAll(text))) {
      if (slot === excludeSlot) continue;
      this.answered.add(slot);
      this.slots[slot] = value;
    }
  }

  /** Absorb volunteered answers without ever skipping a question we must ask.
   *  Questions absorb nothing (a question is not an answer); while a question
   *  is outstanding, only slots other than that question's are absorbed —
   *  the question itself is credited by the ordinary-answer branch. */
  private absorbFor(intent: string, text: string): void {
    if (intent === "question") return;
    if (!this.awaitingPitch && this.askedCurrent) this.absorb(text, this.askedCurrent);
    else this.absorb(text);
  }

  private onFinal(text: string): AgentAction[] {
    if (/mailbox is full/i.test(text)) {
      this.fullMailbox = true;
      this.mode = "done";
      return [{ type: "hangup", reason: "mailbox full" }];
    }

    if (this.mode === "connecting" || this.mode === "menu") {
      if (ivr.isMenu(text)) return this.navigateFinal(text);
      if (ivr.isVoicemail(text)) { this.mode = "voicemail"; return []; }
      if (ivr.isHold(text)) { this.mode = "hold"; this.holdSince = this.lastEventAt; return []; }
      if (ivr.isRecording(text)) { this.mode = "done"; return [{ type: "hangup", reason: "dead end" }]; }
      // A person.
      this.mode = "conversation";
      this.awaitingPitch = true;
      this.awaiting = true;
      return this.say(`${this.c.greeting} ${this.c.pitch}`);
    }

    if (this.mode === "hold") {
      if (ivr.isMenu(text)) return this.navigateFinal(text);
      if (ivr.isVoicemail(text)) { this.mode = "voicemail"; return []; }
      if (ivr.isHold(text) || ivr.isRecording(text)) return [];
      // A person has reached us (possibly after a transfer): no re-pitch.
      this.mode = "conversation";
      this.holdSince = null;
      this.holding = false;
      this.awaitingPitch = false;
      this.interrupted = false;
      const before = this.answered.size;
      this.absorb(text);
      if (this.answered.size > before || this.askedCurrent) {
        // An answer to the held question, or a volunteer: move on from what we know.
        if (this.answered.size > before && this.askedCurrent) this.answered.add(this.askedCurrent);
        return this.nextLine();
      }
      return this.nextLine();
    }

    if (this.mode === "closing") {
      this.mode = "done";
      return this.say(this.c.goodbye);
    }
    if (this.mode !== "conversation") return [];

    // Conversation.
    if (ivr.isHold(text)) { this.holding = true; this.holdingSince = this.lastEventAt; return []; }
    this.holding = false;
    this.holdingSince = null;

    if (this.interrupted) {
      const wasPitch = this.interruptedWasPitch;
      this.interrupted = false;
      this.interruptedWasPitch = false;
      this.absorb(text);
      // Never replay the interrupted line. A cut-off pitch just leads to the questions;
      // a cut-off question is re-asked at most via the normal answer path below.
      if (wasPitch) { this.awaitingPitch = false; this.awaiting = false; return this.nextLine(); }
    }

    const intent = nlu.intent(text);
    if (intent === "not_interested" || intent === "call_later") {
      this.mode = "done";
      return this.say(this.c.goodbye);
    }
    if (intent === "clarify_company") {
      this.absorbFor(intent, text);
      return this.clarifyReply("Larkspur Events. ");
    }
    if (intent === "clarify") {
      this.absorbFor(intent, text);
      if (this.clarified) return this.nextLine(); // don't repeat the same short answer twice
      this.clarified = true;
      return this.clarifyReply("Sure — we plan about four hundred corporate events a year and bring steady, recurring catering work, paid in thirty days. ");
    }
    if (intent === "question") {
      return this.nextLine();
    }

    // Ordinary answer: record anything volunteered, and credit the question we asked.
    this.absorbFor(intent, text);
    if (this.awaitingPitch) {
      this.awaitingPitch = false;
      return this.nextLine();
    }
    if (this.askedCurrent) this.answered.add(this.askedCurrent);
    return this.nextLine();
  }
}

export function createAgent(campaign: Campaign): Agent {
  return new CallAgent(campaign);
}
