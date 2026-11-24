# How Larkspur's calls get placed

Riley doesn't decide who to call. The dialer (not in this repo) picks the vendors, places each call from one of Larkspur's phone numbers, and connects the audio to the call agent. When the call ends, Treater's post-call labeler reads the transcript and writes the outcome.

## Larkspur's setup today

- Four caller IDs, +1 617-555-0101 through 0104. The dialer rotates through them in order.
- 20 concurrent lines on Larkspur's trunk.
- Calls go out between 9 AM and 5 PM in the vendor's local time, Monday to Friday.
- 300 calls a day. The dialer fills up to 90 of those slots with retries and the rest with vendors it hasn't called yet.
- A vendor is retried 3 or more days after their last call unless that call's outcome was `qualified` or `voicemail_left`. The dialer doesn't look at any other field.

## Treater calling policy (all customers)

- Never call a vendor again after they've said no.
- If someone asks us to call back, call back when they asked.
- At most 3 attempts per vendor in any 30 days, and at most one voicemail.
- Keep each caller ID under 150 calls a day. Carriers label numbers "Spam Likely" when they place a lot of short calls, and once a number is labelled most people stop picking up. A labelled number gets retired.
- A new caller ID takes about 10 business days to register with the carriers before it can be used.

## Data

- `ops/vendors.csv`: the 5,400 vendors on Larkspur's partner list.
- `ops/calls.jsonl`: every call from the last two weeks, one JSON object per line. `line_seconds` runs from dial to hangup. `far_end` is what answered: a person, a phone menu, a hold queue, voicemail, a silent pickup, or nobody. `outcome` is the labeler's verdict, which is keyword rules and not very good. `transcript` is set for calls that reached a person.

## Files the dialer reads

Before each batch, the dialer reads two files if they exist:

- `out/do_not_call.csv` with columns `vendor_id,reason`. Vendors listed here are never called again.
- `out/callbacks.csv` with columns `vendor_id,call_on` (a date, `YYYY-MM-DD`). The vendor is held until that date, then called first that day.

Neither file exists yet.
