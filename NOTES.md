# Notes

## What I prioritised, and why

1. **The agent, to a clean local eval (22.7 → 100).** It was the only thing I could verify end-to-end, and the failure modes were clear from `calls/`: pressing the first menu digit, pitching into hold queues and voicemail greetings, replaying the whole pitch after an interruption or "what company?", and re-asking answers people had already volunteered. The fixes are in `src/agent.ts` (state machine: silent on hold, one voicemail after the tone, no replay on interrupt, track volunteered slots), `src/ivr.ts` (score every "press N" option against the goal, word numbers, voice menus, stay-on-the-line), and `src/nlu.ts` (decline/call-back intents, multi-slot extraction). Monday disclosure went in `campaign.json` (first sentence of greeting and voicemail).
2. **Today's suppression files.** Jo needed them by 1:30 for the 2:00 PM batch, and the labeler's `outcome` is demonstrably wrong (see below). `scripts/build_suppression_lists.py` builds them from transcripts: any stop/clear-no/wrong-number in any call → `do_not_call.csv` (190); last transcript-bearing call with a parseable future date → `callbacks.csv` (109). Weekend dates roll to Monday; past dates clamp to 2026-11-13.
3. **Saying no to Monday's ramp, with a plan.** Four caller IDs cap at ~600 compliant calls/day and new numbers take 10 business days — no amount of agent work fixes that.

## Backburner

Dialer attempt/voicemail counting, labeler rework, list expansion, trunk load-testing, and any LLM free-form path. I sketched them in DESIGN.md rather than building half of them. I also did not suppress vendors purely for having 4 calls in two weeks (266 of them) — that's a dialer bug, and DNCing them would throw away reachable vendors; it needs the attempt counter instead.

## Judgement calls (no clear right answer)

- **Any "no" wins, even if a later call sounded interested** (one vendor in the data does both). Policy says never call again after a no; the transcripts are per-call samples, so I treated the no as binding and flagged it rather than silently overriding.
- **Ambiguous deferrals ("not right now", "maybe later") are not DNCs** — only explicit nos/stops and wrong numbers are. Callbacks use only parseable dates; vague "sometime" requests are left to the dialer's normal retry, which I know is imperfect.
- **A 4.5 s silence probe** in the connecting state: silent pickups hang up after a few seconds unless the agent speaks, but menus/voicemail speak first. 4.5 s is a compromise I verified against the visible scenarios; hidden silent pickups shorter than that may still be lost.
- **Campaign wording:** I changed only the disclosure in greeting/voicemail, not the pitch or questions, since the hidden eval uses `campaign.json` as left and the script is Larkspur's.

## With more time

A second look at ops transcripts with a human-reviewed sample of the suppression lists (my classifier is heuristic — e.g. "Thanksgiving week ate us alive" is a deferral, not a request); scenario coverage for transfer mid-conversation, full mailboxes, and Spanish menus; and a dialer spec with attempt counting and automated 24 h suppression.

## AI tools and time

Used Muse (this session) throughout — reading, implementing, and running the eval/test loop. Roughly 45 minutes of wall-clock work.
