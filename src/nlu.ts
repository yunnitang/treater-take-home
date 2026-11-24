/** Lightweight intent and slot extraction for what the far end says. */

export type Intent = "clarify" | "not_interested" | "call_later" | "question" | "answer";

const CLARIFY = /\b(sorry|what|who|come again|say that again|tell me more|go on|keep going|more about)\b/;
const NOT_INTERESTED = /\b(not interested|no thanks|no thank you|we'?re all set|not looking)\b/;
const CALL_LATER = /\b(bad time|call (me )?back|busy right now|in the middle of)\b/;

export function intent(text: string): Intent {
  const t = text.toLowerCase();
  if (CLARIFY.test(t) && t.includes("?")) return "clarify";
  if (CLARIFY.test(t) && /tell me more|go on|keep going/.test(t)) return "clarify";
  if (t.trim().endsWith("?")) return "question";
  return "answer";
}

export const NOT_INTERESTED_RE = NOT_INTERESTED;
export const CALL_LATER_RE = CALL_LATER;

const SLOT_PATTERNS: Record<string, RegExp> = {
  services: /\b(lunch\w*|buffets?|plated|bbq|barbecue|tacos?|sandwich\w*|salads?|platters?|bartend\w*|dinners?|catering)\b/,
  area: /\b(north|south|east|west|county|town|downtown|city|cities|area|side|valley|around|metro|within)\b/,
  insurance: /\b(insur\w*|liability|covered|coi|bonded)\b|\byes\b|\byeah\b|\bwe do\b/,
  crews: /\b(\d+|one|two|three|four|five|six|seven|eight|nine|ten|a couple|a few)\b.*\b(crews?|teams?|trucks?|vans?|guys|staff|people|events)\b|\b(crews?|teams?)\b/,
};

/** Returns the caller's answer for `slot` if this text contains one. */
export function extract(slot: string, text: string): string | null {
  const re = SLOT_PATTERNS[slot];
  return re && re.test(text.toLowerCase()) ? text.trim() : null;
}
