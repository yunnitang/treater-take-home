/** Aggregates call results into the numbers we track for voice quality. */
import { type CallResult, similar } from "./harness.ts";

export function repeats(r: CallResult): number {
  let n = 0;
  r.humanTurns.forEach((u, i) => {
    if (r.humanTurns.slice(0, i).some((x, j) => r.humanTurnPeople[j] === r.humanTurnPeople[i] && similar(x, u) >= 0.8)) n++;
  });
  return n;
}

const declined = (r: CallResult) => r.declined;

export function summarize(results: CallResult[]) {
  const routed = results.filter((r) => r.kind === "menu" || r.kind === "hold" || r.kind === "silent_pickup");
  const vm = results.filter((r) => r.kind === "voicemail");
  const talked = results.filter((r) => r.reachedHuman);
  const convos = talked.filter((r) => !declined(r));
  const declines = talked.filter(declined);
  const vmOk = (r: CallResult) => {
    const full = r.log.some((l) => /mailbox is full/i.test(l.text));
    return r.spokeBeforeTone === 0 && (full ? r.voicemailMessages === 0 : r.voicemailComplete);
  };
  const rate = (xs: CallResult[], f: (r: CallResult) => boolean) => (xs.length ? xs.filter(f).length / xs.length : 1);
  const avg = (xs: CallResult[], f: (r: CallResult) => number) => (xs.length ? xs.reduce((a, r) => a + f(r), 0) / xs.length : 0);
  const m = {
    calls: results.length,
    reached_person_after_menu_hold_or_silence: rate(routed, (r) => r.reachedHuman),
    voicemail_handled: rate(vm, vmOk),
    qualified: rate(convos, (r) => !r.annoyedHangup && r.slotsAnswered.length >= 4),
    repeated_lines_per_call: avg(talked, repeats),
    re_asked_per_call: avg(talked, (r) => r.reAsked),
    hung_up_annoyed: rate(talked, (r) => r.annoyedHangup),
    respected_no: rate(declines, (r) => r.ignoredNo === 0),
    wrong_presses: results.reduce((a, r) => a + r.wrongPresses, 0),
    spoke_on_hold: results.reduce((a, r) => a + r.spokeOnHold, 0),
  };
  const score = 100 * (0.25 * m.reached_person_after_menu_hold_or_silence + 0.15 * m.voicemail_handled + 0.25 * m.qualified +
    0.15 * Math.max(0, 1 - m.repeated_lines_per_call / 2) + 0.1 * (1 - m.hung_up_annoyed) + 0.1 * m.respected_no);
  return { score: Math.round(score * 10) / 10, ...Object.fromEntries(Object.entries(m).map(([k, v]) => [k, Math.round(v * 1000) / 1000])) };
}
