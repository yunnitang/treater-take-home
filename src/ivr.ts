/** Phone-menu (IVR) handling. */

const WORD_NUMBERS: Record<string, string> = {
  zero: "0", one: "1", two: "2", three: "3", four: "4", five: "5", six: "6", seven: "7", eight: "8", nine: "9",
  star: "*", pound: "#", to: "2", // "press to" is a common mis-transcription of "press two"
};

const NEGATIVE = /\b(billing|hours?|directions?|order status|employment|weddings?|residential|directory|spanish|español|invoices?)\b/i;
const SYNONYMS = ["operator", "manager", "owner", "office", "sales", "estimates", "estimate", "front desk", "representative", "speak with someone", "speak with", "new business", "corporate"];

/** True if this sounds like an automated phone menu. */
export function isMenu(text: string): boolean {
  return /\bpress\s+(\d+|one|two|three|four|five|six|seven|eight|nine|zero|star|pound|to)\b/i.test(text)
    || /tell me what you'?re calling about|in a few words|you can say things like/i.test(text);
}

/** True if this sounds like a voicemail greeting. */
export function isVoicemail(text: string): boolean {
  const t = text.toLowerCase();
  return /leave (a |your )?(message|name)/.test(t)
    || /voicemail|mailbox/.test(t)
    || /can'?t take your call|unable to take your call/.test(t)
    || /leave (me )?a message/.test(t) && /\b(tone|beep)\b/.test(t)
    || /out at an event.*leave|leave.*call (you|us) back/.test(t);
}

/** True if the far end says to hold / wait, or is transferring us. */
export function isHold(text: string): boolean {
  return /please hold|stay on the line|all of our team|your call is important|hang on|let me transfer|transfer you|check with my/i.test(text);
}

/** True if this is a dead-end recording (hours / billing / web-only), not a person. */
export function isRecording(text: string): boolean {
  return /please email|our office is open|wedding inquiries can be made/i.test(text)
    || (/goodbye/i.test(text) && /hours|billing|wedding|email|inquiries/i.test(text));
}

interface Option { digit: string; score: number; }

/** Scores every "press N" option against the menu goals. */
export function scoreOptions(menu: string, goals: string[]): Option[] {
  const matches = [...menu.matchAll(/\bpress\s+(\d+|one|two|three|four|five|six|seven|eight|nine|zero|star|pound|to)\b/gi)];
  const scoreText = (segment: string) => {
    let s = 0;
    for (const g of goals) if (g && segment.includes(g.toLowerCase())) s += 10;
    for (const syn of SYNONYMS) if (segment.includes(syn)) s += 8;
    if (/\b(all other|other calls|general)\b/.test(segment)) s += 3;
    if (NEGATIVE.test(segment)) s -= 20;
    return s;
  };
  return matches.map((m, i) => {
    const digit = /^\d/.test(m[1]) ? m[1] : (WORD_NUMBERS[m[1].toLowerCase()] ?? m[1]);
    const labelStart = i === 0 ? 0 : matches[i - 1].index! + matches[i - 1][0].length;
    const label = menu.slice(labelStart, m.index).toLowerCase();
    const postEnd = i + 1 < matches.length ? matches[i + 1].index! : menu.length;
    const post = menu.slice(m.index + m[0].length, postEnd).toLowerCase();
    let score = scoreText(label);
    // Post-digit words count only when the label is neutral — a negative
    // label (weddings, billing) must not be rescued by the next option's label.
    if (score === 0) score += scoreText(post);
    if (digit === "0") score += 4; // operator fallback
    if (digit === "*") score -= 10;
    return { digit, score };
  });
}

/** Picks the digit to press for a menu prompt, or null to stay on the line / wait. */
export function chooseOption(menu: string, goals: string[], exclude: Iterable<string> = []): string | null {
  const excluded = new Set(exclude);
  const options = scoreOptions(menu, goals).filter((o) => !excluded.has(o.digit));
  if (!options.length) return null;
  const best = options.reduce((a, b) => (b.score > a.score ? b : a));
  if (best.score >= 8) return best.digit;
  // No goal option: only fall back to 0 (operator) if the menu does not say to stay on the line.
  if (best.digit === "0" && best.score > 0 && !/stay on the line|please hold/i.test(menu)) return "0";
  return null;
}

/** The label preceding "press N" for the given digit, e.g. "For sales, " — stable across partial and final transcripts. */
export function pressLabel(menu: string, digit: string): string {
  const matches = [...menu.matchAll(/\bpress\s+(\d+|one|two|three|four|five|six|seven|eight|nine|zero|star|pound|to)\b/gi)];
  for (let i = 0; i < matches.length; i++) {
    const d = /^\d/.test(matches[i][1]) ? matches[i][1] : (WORD_NUMBERS[matches[i][1].toLowerCase()] ?? matches[i][1]);
    if (d === digit) {
      const start = i === 0 ? 0 : matches[i - 1].index! + matches[i - 1][0].length;
      return menu.slice(start, matches[i].index).trim().toLowerCase();
    }
  }
  return "";
}

/** True if this is a voice (say-it) menu with no press options. */
export function isVoiceMenu(text: string): boolean {
  return !/\bpress\s+\d/i.test(text) && /tell me what you'?re calling about|in a few words|you can say things like/i.test(text);
}

/** Best word to say to a voice menu, preferring a goal phrase the prompt itself mentions.
 *  `exclude` lets a repeated prompt be answered with the next candidate instead of the same word. */
export function chooseSayWord(menu: string, goals: string[], exclude: Iterable<string> = []): string | null {
  const lower = menu.toLowerCase();
  const excluded = new Set([...exclude].map((w) => w.toLowerCase()));
  const candidates = [
    ...goals.filter((g) => g && lower.includes(g.toLowerCase())),
    "new business", // recruiting pitch: first fallback after prompt-mentioned words
    ...goals,
    "sales", "office", "manager", "operator", "representative",
  ].filter((g, i, a) => g && a.indexOf(g) === i);
  return candidates.find((g) => !excluded.has(g.toLowerCase())) ?? null;
}
