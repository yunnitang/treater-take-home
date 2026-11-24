/**
 * The outbound call agent: decides what to say, when to listen, and how to get through phone menus.
 *
 * In production an LLM can handle free-form replies. Vendor-recruiting campaigns only use the scripted path, which is
 * what's here.
 */
import * as ivr from "./ivr.ts";
import * as nlu from "./nlu.ts";
import type { Agent, AgentAction, AgentEvent, Campaign } from "./types.ts";

const SILENCE_HANGUP_MS = 8_000; // nothing heard for this long: assume the line is dead
const REPROMPT_MS = 4_000; // waiting for an answer this long: ask again

type Mode = "connecting" | "menu" | "conversation" | "voicemail" | "closing" | "done";

export class CallAgent implements Agent {
  private c: Campaign;
  private mode: Mode = "connecting";
  private speaking = false;
  private lastSaid = "";
  private lastActivity = 0;
  private step = -1; // -1 = pitch not yet given; 0..n-1 = question index; n = closing
  private awaiting = false;
  private interruptedLine: string | null = null;
  slots: Record<string, string> = {};

  constructor(campaign: Campaign) {
    this.c = campaign;
  }

  handle(e: AgentEvent): AgentAction[] {
    switch (e.type) {
      case "connected":
        this.lastActivity = e.at;
        return [];
      case "speech":
        this.lastActivity = e.at;
        if (!e.final) {
          // Act on menus as soon as we hear our option, so we don't wait through the whole prompt.
          if (this.mode === "connecting" || this.mode === "menu") {
            if (ivr.isMenu(e.text)) return this.navigate(e.text);
          }
          return [];
        }
        return this.onFinal(e.text);
      case "tone":
        if (this.mode === "voicemail") return this.say(this.c.voicemail);
        return [];
      case "agent_done":
        this.speaking = false;
        this.lastActivity = e.at;
        if (this.mode === "voicemail" || this.mode === "done") return [{ type: "hangup", reason: "finished" }];
        return [];
      case "interrupted":
        this.speaking = false;
        this.interruptedLine = this.lastSaid;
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
    this.lastSaid = text;
    return [{ type: "say", text }];
  }

  private navigate(menu: string): AgentAction[] {
    this.mode = "menu";
    const digit = ivr.chooseOption(menu, this.c.menuGoals);
    return digit ? [{ type: "press", digits: digit }] : [];
  }

  private onTick(at: number): AgentAction[] {
    if (this.speaking || this.mode === "done") return [];
    const quiet = at - this.lastActivity;
    if (this.mode === "conversation" && this.awaiting && quiet >= REPROMPT_MS) {
      this.lastActivity = at;
      return this.say(this.lastSaid);
    }
    if (quiet >= SILENCE_HANGUP_MS) {
      this.mode = "done";
      return [{ type: "hangup", reason: "no response" }];
    }
    return [];
  }

  private onFinal(text: string): AgentAction[] {
    if (this.mode === "connecting" || this.mode === "menu") {
      if (ivr.isMenu(text)) return this.navigate(text);
      if (ivr.isVoicemail(text)) {
        this.mode = "voicemail";
        return [];
      }
      this.mode = "conversation";
      this.step = -1;
      this.awaiting = true;
      return this.say(`${this.c.greeting} ${this.c.pitch}`);
    }
    if (this.mode === "closing") {
      this.mode = "done";
      return this.say(this.c.goodbye);
    }
    if (this.mode !== "conversation") return [];

    if (this.interruptedLine) {
      const line = this.interruptedLine;
      this.interruptedLine = null;
      return this.say(line);
    }

    const intent = nlu.intent(text);
    if (intent === "clarify") return this.say(this.currentLine());

    let prefix = "";
    if (intent === "question") prefix = "Great question, I'm glad you asked. ";
    if (this.step >= 0) {
      const q = this.c.questions[this.step];
      const value = nlu.extract(q.slot, text);
      if (value === null) return this.say(prefix + q.text);
      this.slots[q.slot] = value;
    }
    this.step++;
    if (this.step >= this.c.questions.length) {
      this.mode = "closing";
      this.awaiting = false;
      return this.say(prefix + this.c.closing);
    }
    return this.say(`${prefix}Got it, thanks! ${this.c.questions[this.step].text}`);
  }

  private currentLine(): string {
    if (this.step < 0) return `${this.c.greeting} ${this.c.pitch}`;
    return this.c.questions[this.step].text;
  }
}

export function createAgent(campaign: Campaign): Agent {
  return new CallAgent(campaign);
}
