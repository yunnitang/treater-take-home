/** Scenario format: what's on the other end of the line. See scenarios/*.json. */

export type Node =
  | { type: "menu"; prompt: string; options: Record<string, string>; sayOptions?: Record<string, string>; timeoutMs?: number; repeats?: number; onTimeout?: string }
  | { type: "recording"; text: string; then?: string } // plays, then goes to `then` or hangs up
  | { type: "hold"; ms: number; announce?: string; announceEveryMs?: number; then: string }
  | { type: "voicemail"; greeting: string; full?: boolean }
  | { type: "silent"; ms: number; then: string } // picked up, nobody speaks until the agent does
  | { type: "human"; persona: Persona };

export interface Persona {
  opening: string; // e.g. "Golden Fork Kitchen, this is Mike."
  answers: Record<string, string>; // slot -> what they say when asked (or volunteer)
  volunteer?: string[]; // slots they mention unprompted after the pitch
  quirks?: Quirk[]; // in order, triggered after the pitch
  holdOn?: { slot: string; ms: number }; // "hang on, let me check" before answering this slot
  bargeInAfterWords?: number; // talks over a long first pitch after this many words
  patience?: number; // how many repeats or re-asks before they hang up (default 2)
}

export type Quirk = "clarify_company" | "tell_me_more" | "not_interested" | "call_later" | "quiet";

export interface Scenario {
  id: string;
  kind: "human" | "menu" | "hold" | "voicemail" | "silent_pickup";
  description?: string;
  start: string;
  nodes: Record<string, Node>;
}
