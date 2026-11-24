# Treater take-home

Thank you for taking the time to complete this exercise. You have 60 minutes. There's more here than can reasonably be done in an hour, on purpose. Moreover, the exercise has several things pulling in different directions. We designed this to understand your judgement and communication: what you prioritize, what you choose to implement or defer, and how you explain your choices. Please stop at or before 60 minutes; we are explicitly not looking for completion.

## Setup

You need Node 22.18 or newer and nothing else. Node 22.18+ runs TypeScript files directly, so there's no build step.

```
node -v          # v22.18.0 or later. If not available: nvm install 22, brew install node@22, or nodejs.org
npm test
npm run eval
```

`npm install` only fetches TypeScript for the optional `npm run typecheck`.
Feel free to use any libraries and AI tools you like.

## The problem

It's Thursday, November 12, 2026, 1:00 PM Eastern. Larkspur Events plans several hundred corporate events a year. They use Treater's voice agent, Riley, to call local caterers and recruit them as vendors. Riley pitches Larkspur, asks four qualifying questions (services, area, insurance, crews), and promises a partner packet. Riley places about 300 calls a day for Larkspur.

You have been deploying Riley for this account. This includes the call agent (the code that listens to the call, decides what to say, and gets through phone menus; note that this is a synthetic model of a true AI agent) and the files that tell the dialer who not to call. This just arrived in the shared Slack channel:

> Hi team! Thanks for all the help getting this running; the vendors who finish the call have been great.
>
> A couple of things from our network team: a few caterers mentioned Riley repeated himself, and one said he kept talking while she had him on hold. We're also seeing a lot of calls end without reaching anyone at companies we know should be open during those hours, and a few vendors said they never got a voicemail even though we see Riley called.
>
> Our holiday-season recruiting starts Monday and we'd love to ramp about 7x, from 300 to 2,000 calls a day. Could you take a look and let us know if we're good to go? An update by end of day would be great so we can align by Friday EOD.
>
> Thanks!
> Morgan Reyes
> Partner Network Manager
> Larkspur Events

A few other messages came in this morning. They're in `inbox/`.

## What's in the repo

| Path | What it is |
| --- | --- |
| `src/agent.ts` | The call agent. The telephony layer sends it events (the far end's speech as partial and final transcripts, tones, interruptions, and a tick every 250 ms) and it returns actions (say something, press keys, hang up). The contract is in `src/types.ts`. |
| `src/ivr.ts`, `src/nlu.ts` | Phone menu handling, and intent and answer extraction. |
| `campaign.json` | Larkspur's script: greeting, pitch, questions, closing, voicemail, and the menu options we want. |
| `sim/` | A call simulator with phone menus, hold queues, voicemail, and people with their own habits. `npm run call -- scenarios/08_hold_queue.json` prints one call. `npm run eval` runs every scenario and prints the metrics we track. |
| `scenarios/` | 14 scenarios to develop against. |
| `calls/` | Transcripts of 16 production calls from yesterday. Production does some things the simulator doesn't model yet, so trust these over `sim/`. |
| `ops/`, `docs/telephony.md` | The vendor list, every call from the last two weeks with transcripts, and how the dialer works. |
| `inbox/` | Other messages from this morning. |
| `tests/` | The test suite (`npm test`). It passes. |

## What to send back

A repo or zip with:

1. Your changes, as commits, with tests as appropriate. Keep `createAgent` in `src/agent.ts` and the event and action types as they are. We'll run your agent against a few hundred calls you haven't seen, using our own copy of the simulator and `campaign.json` as you leave it, and score it with the metrics `npm run eval` prints. Our simulator covers everything you can see in `calls/`, including what this repo's `sim/` doesn't.
2. `out/do_not_call.csv` and `out/callbacks.csv`, in the formats in `docs/telephony.md`, if you produce them. We'll score them against vendor calls.
3. `messages.md`: any messages you'd send Morgan or anyone else, including on our team (feel free to come up with roles), each marked with the minute you'd send it (for example `[0:12]`; minute 0 is 1:00 PM in the story).
4. `DESIGN.md`, half a page at most: Larkspur wants 2,000 calls a day starting next week. Sketch what the system around the agent needs for that: the dialer, caller IDs, the do-not-call and callback pipeline, quality control, and how you'd know ramping to 2,000 a day is safe. Let us know what you'd do for Monday and what should be punted.
5. `NOTES.md`, one page at most: what you prioritized and why; what you chose to put on the backburner; decisions you had to make where there was no clear right answer and why you made them that way; what you'd do if you had more time; and which AI tools you used and roughly how long you spent.

Again, we do not expect you to get to a perfect outcome in an hour. We would love to understand how you approach problems from the start.

We'll follow up with a meeting to discuss your work and next steps.
