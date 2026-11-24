/**
 * The contract between the call agent and the telephony layer. In production these events come from the media
 * server (streaming speech-to-text, tone detection) and actions go back to it (text-to-speech, DTMF). The simulator
 * in sim/ produces the same events.
 *
 * Times are milliseconds since the call was placed.
 */
export type AgentEvent =
  | { type: "connected"; at: number } // the far end picked up (could be a person, a phone menu or voicemail)
  | { type: "speech"; at: number; text: string; final: boolean } // far-end speech; partial results repeat the utterance so far
  | { type: "tone"; at: number } // a beep, e.g. a voicemail recording tone
  | { type: "agent_done"; at: number } // the agent finished saying its last utterance
  | { type: "interrupted"; at: number; spoken: string } // the far end talked over the agent; `spoken` is what got out
  | { type: "tick"; at: number } // every 250 ms
  | { type: "ended"; at: number }; // the far end hung up

export type AgentAction =
  | { type: "say"; text: string } // speak (cancels anything still being said)
  | { type: "press"; digits: string } // send DTMF
  | { type: "hangup"; reason: string };

export interface Agent {
  handle(event: AgentEvent): AgentAction[];
}

export interface Question {
  slot: string;
  text: string;
}

export interface Campaign {
  company: string;
  agentName: string;
  greeting: string; // first thing said to a person
  pitch: string;
  questions: Question[];
  closing: string;
  goodbye: string;
  voicemail: string;
  /** Words that identify the phone-menu option we want: someone who can talk about taking on new work. */
  menuGoals: string[];
}
