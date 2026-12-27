# Larkspur ramp to 2,000 calls/day — design sketch

**Verdict: not Monday.** The agent is ready; the calling infrastructure is not. Monday should stay at ~300/day. Order the caller IDs today — the lead time, not the engineering, is the critical path.

## The hard constraints

- **Caller IDs.** 4 numbers × 150 calls/day (carrier "Spam Likely" threshold) = 600/day maximum. 2,000/day needs ≥14 numbers; plan for 18–20, because short calls (20% of the last two weeks were <15 s) trigger labelling faster and labelled numbers get retired. New numbers take ~10 business days to register. This alone pushes full volume to late November at the earliest.
- **Vendor pool.** 5,400 vendors, max 3 attempts / 30 days, max 1 voicemail. Even calling every vendor every time allowed sustains only ~540 attempts/day. 2,000/day is a 3-day burst through the whole list, not a steady state. We need list expansion/segmentation (fresh, not-yet-called vendors first; retries capped), or the "ramp" burns the pool and then stalls.
- **Dialer correctness.** Today retries are ≥3 days after the last call unless the labeler says `qualified`/`voicemail_left`. The labeler caught only 91/419 voicemail pickups and missed 43 clear refusals, so vendors were re-called after saying no and got second voicemails. The dialer needs per-vendor attempt and voicemail counters from the call record, plus suppression applied within Priya's 24 h SLA (automated, not a manual file load). Local-time 9–5 Mon–Fri already holds in the data — keep it, and verify it in tests.

## What changes, in order

1. **Now (Thu/Fri):** order 18–20 caller IDs; ship the agent fixes (done — including hold/transfer/closing timeouts and disclosure in `campaign.json`); load today's DNC/callback files; fix retry/attempt counting.
2. **Staged ramp, gated:** 300 → 600 (only once short-call rate and answer rate hold) → 1,000 → 2,000, each step held ≥2 business days. Gate each step on: answer rate per caller ID, "Spam Likely" reports, repeat/re-ask rate, annoyed-hangup rate, and suppression lag. Trunk capacity (20 lines) is probably not binding at the mean (~2 concurrent at 2,000/day over 8 h), but load-test with a hold-heavy mix before trusting it — hold queues occupy lines for a minute+.
3. **Quality control:** 100% automated checks (repeats, re-asks, spoke-on-hold, spoke-before-tone, respected-no) on every call, plus a human listen sample (5% at 600/day, 2% at 2,000/day) with a named owner. Post-call labelling moves to a transcript-based classifier with human review of a sample — never `outcome` alone again.

## Punted

List enrichment beyond the current 5,400; LLM free-form conversation (scripted path only); inbound handling; and any change to the 9–5 local calling window. Revisit after 1,000/day is stable.
