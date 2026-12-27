/** Lightweight intent and slot extraction for what the far end says. */

export type Intent = "clarify_company" | "clarify" | "not_interested" | "call_later" | "question" | "answer";

const CLARIFY = /\b(sorry|what|who|come again|say that again|tell me more|go on|keep going|more about|again)\b/;
const NOT_INTERESTED = /^(?:\s*(?:no[.!]?|nah\b[^.?!]*[.!]?)\s*$|\b(?:not interested|no thanks|no thank you|we'?re all set|not looking|hard no|stop calling|don'?t call|do not call|remove (?:us|me)|take us off|not for us|we'?ll pass|gonna pass|i'?m not interested|we'?re not interested)\b|\bno\b.*\b(?:stop|bye|don'?t call|remove)\b)/i;
// Hard callback requests/deferrals, and soft ones (month / "sometime") that
// only count with request language — otherwise ordinary answers like
// "March is our busiest season" read as call-later requests.
const CALL_LATER = /\b(call (me )?back|bad time|try (me )?(again )?(tomorrow|monday|tuesday|wednesday|thursday|friday|next|in)|tomorrow|next week|two weeks|a fortnight|fortnight|later today|this evening)\b/i;
const CALL_LATER_SOFT = /\b(in the spring|after the holidays|next month|january|march|sometime)\b/i;
const CALL_LATER_GATE = /\b(call|try|after|decide|not making|ring|hit me|booked through)\b/i;

export function intent(text: string): Intent {
  const t = text.toLowerCase();
  if (/company again|what.*company|who.*calling|is this a (real person|robot)|real person or a recording/.test(t)) return "clarify_company";
  // An explicit stop / remove wins over a callback phrase ("don't call back").
  if (/\b(stop calling|don'?t call|do not call|remove (us|me)|take us off|quit dialing|never be interested)\b/.test(t)) return "not_interested";
  if (NOT_INTERESTED.test(t)) return "not_interested";
  if (CALL_LATER.test(t) || (CALL_LATER_SOFT.test(t) && CALL_LATER_GATE.test(t))) return "call_later";
  if (CLARIFY.test(t) && t.includes("?")) return "clarify";
  if (CLARIFY.test(t) && /tell me more|go on|keep going|more about/.test(t)) return "clarify";
  if (t.trim().endsWith("?")) return "question";
  return "answer";
}

export const NOT_INTERESTED_RE = NOT_INTERESTED;
export const CALL_LATER_RE = CALL_LATER;

const SLOT_PATTERNS: Record<string, RegExp> = {
  services: /\b(lunch\w*|buffets?|plated|bbq|barbecue|tacos?|sandwich\w*|salads?|platters?|bartend\w*|dinners?|drop-?off|mediterranean|italian|mexican|tex-mex|charcuterie|family style|grill|lobster|ziti|deli|subs?)\b/i,
  // No bare "policy": a question about *their* policy is not an insurance answer.
  insurance: /\b(insur\w*|liability|covered|coi|bonded|insured)\b/i,
  // No people/events/guy headcounts: "500 people" is a service volume, not a crew count.
  crews: /\b(\d+|one|two|three|four|five|six|seven|eight|nine|ten|a couple|a few|several)\b[^.?!]{0,30}\b(crews?|teams?|trucks?|vans?|staff)\b|\b(crews?|teams?)\b/i,
};

function isArea(text: string): boolean {
  if (/\b(cover|county|towns?|downtown|cities?|metro|valley|north|south|east|west|within)\b/i.test(text)) return true;
  if (/\bspeaking\b|this is [A-Z]/i.test(text)) return false; // a greeting, not an area
  // A list of capitalized place names, e.g. "Mostly Danvers and Peabody."
  // (Adjacent capitalized words at the start are a company name, not towns.)
  const caps = text.split(/\s+/).filter((w, i) => i > 0 && /^[A-Z][a-z]+/.test(w) && !/^(events|kitchen|catering|table|provisions|company)$/i.test(w.replace(/[^A-Za-z]/g, "")));
  return caps.length >= 2 && (/,\s*[A-Z][a-z]/.test(text) || /\s+and\s+[A-Z][a-z]/.test(text));
}

/** Returns the caller's answer for `slot` if this text contains one. */
export function extract(slot: string, text: string): string | null {
  if (slot === "area") return isArea(text) ? text.trim() : null;
  const re = SLOT_PATTERNS[slot];
  return re && re.test(text) ? text.trim() : null;
}

/** Scans an utterance for answers to any slot (people volunteer several at once). */
export function extractAll(text: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const slot of ["services", "area", "insurance", "crews"]) {
    const v = extract(slot, text);
    if (v) out[slot] = v;
  }
  return out;
}
