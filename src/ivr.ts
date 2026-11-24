/** Phone-menu (IVR) handling. */

/** True if this sounds like an automated phone menu. */
export function isMenu(text: string): boolean {
  return /\bpress \d\b/i.test(text);
}

/** True if this sounds like a voicemail greeting. */
export function isVoicemail(text: string): boolean {
  const t = text.toLowerCase();
  return /leave (me )?a message/.test(t) && /\b(tone|beep)\b/.test(t);
}

/** Picks the digit to press for a menu prompt. */
export function chooseOption(menu: string, _goals: string[]): string | null {
  const m = /press (\d)/i.exec(menu);
  return m ? m[1] : null;
}
