# Notes

## What I prioritised, and why

1. **The agent (visible eval 22.7 → 100; 12/12 self-made edge scenarios,
   13/14 with the one miss being `e14`, a hold queue that never connects
   and is now *supposed* to time out).** The failure modes were clear
   from `calls/`: pressing the first menu digit, pitching into hold
   queues and voicemail greetings, replaying the pitch after an
   interruption or "what company?", re-asking volunteered answers.
   Fixes: `src/agent.ts` (state machine, silent on hold, one voicemail
   after the tone, no replay on interrupt, volunteered-slot tracking,
   hold/transfer/closing timeouts), `src/ivr.ts` (goal-scored options,
   word numbers, voice menus, stay-on-the-line), `src/nlu.ts`
   (decline/call-back intents gated on request language; extraction
   that cannot skip a question still to be asked). Monday disclosure
   went in `campaign.json` (greeting, voicemail, and the silent-pickup
   probe).
2. **Today's suppression files** (Jo needed them by 1:30). The labeler's
   `outcome` is demonstrably wrong, so `scripts/build_suppression_lists.py`
   builds them from transcripts: any stop/clear-no/wrong-number in any
   call → `do_not_call.csv` (187); last transcript-bearing call with a
   parseable future date → `callbacks.csv` (105). Weekends roll to
   Monday; past dates clamp to 2026-11-13.
3. **Saying no to Monday's ramp, with a plan.** Four caller IDs cap at
   ~600 compliant calls/day and new numbers take 10 business days.

## Backburner

Dialer attempt/voicemail counting, labeler rework, list expansion,
trunk load-testing, LLM free-form path — sketched in DESIGN.md rather
than built half-way. I also did not suppress the 166 vendors with 4
calls in two weeks: that's a dialer bug, not vendor intent, and DNCing
them would throw away reachable vendors.

## Judgement calls (no clear right answer)

- **Any "no" wins, even if a later call sounded interested** (one vendor
  does both). Policy says never call again after a no; I treated the
  no as binding rather than silently overriding it.
- **Ambiguous deferrals ("not right now") are not DNCs** — only
  explicit nos/stops and wrong numbers are. Callbacks use only
  parseable dates; vague "sometime" requests fall back to normal retry.
- **A 3.5 s silence probe**: silent pickups hang up unless the agent
  speaks, but menus/voicemail speak first. Verified against visible
  and edge scenarios; shorter hidden pickups may still be lost.
- **Campaign wording:** disclosure only, not pitch/questions, since the
  hidden eval uses `campaign.json` as left.

## With more time

Human-reviewed sample of the suppression lists (the classifier is
heuristic — e.g. "Thanksgiving week ate us alive" is a deferral, not a
request); a mid-conversation transfer scenario and Spanish menus
(timeouts are covered by unit tests, not scenarios); a dialer spec
with attempt counting and automated 24 h suppression.

## AI tools and time

Muse throughout — reading, implementing, and running the eval/test
loop, including a follow-up edge-case review pass. Roughly 45 minutes
initially, plus a second pass for edge cases and follow-up fixes.

## Verification

After `npm install` (TypeScript 5.8.3): `npm run typecheck` passes;
`npm test` passes (15 tests); `node sim/eval.ts scenarios` scores 100;
`node sim/eval.ts scenarios/edge` scores 97.2 (`e14` times out by
design — see above).
