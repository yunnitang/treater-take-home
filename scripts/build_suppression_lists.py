#!/usr/bin/env python3
"""Build out/do_not_call.csv and out/callbacks.csv from ops/calls.jsonl.

The dialer only trusts outcome=qualified|voicemail_left for retries and the
labeler is keyword rules, so these lists are built from the transcripts
themselves (last transcript-bearing call per vendor decides callbacks;
an explicit stop / clear no in ANY call suppresses the vendor).

Run: python3 scripts/build_suppression_lists.py
"""
import csv, json, os, re
from collections import defaultdict
from datetime import date, datetime, timedelta
from zoneinfo import ZoneInfo

TODAY = date(2026, 11, 12)  # story date; dates before this are clamped forward

vendors = {r["vendor_id"]: r for r in csv.DictReader(open("ops/vendors.csv"))}
calls = sorted((json.loads(l) for l in open("ops/calls.jsonl")), key=lambda c: c["started_at_utc"])
by_vendor = defaultdict(list)
for c in calls:
    by_vendor[c["vendor_id"]].append(c)

def far_lines(c):
    return [l.split("FAR", 1)[1].strip() for l in c["transcript"].splitlines() if " FAR " in l]

def local_date(c):
    v = vendors.get(c["vendor_id"])
    dt = datetime.fromisoformat(c["started_at_utc"].replace("Z", "+00:00"))
    return dt.astimezone(ZoneInfo(v["timezone"])).date() if v else dt.date()

STOP = re.compile(
    r"stop calling|don'?t call|do not call|please stop|quit dialing|knock it off|take (us|me) off|remove (us|me|this)|"
    r"put me on (your )?do not call|don'?t call (back|again|this)|never be interested|not gonna be interested|"
    r"already told .* no|told .* no (on|last|the first)|fifth robocall|sixth time|harassment|file a complaint|"
    r"i'?m hanging up and blocking|i'?ll be reporting|i'?m reporting this|\bstop[.!]?\s*$", re.I)
CLEAR_NO = re.compile(
    r"not interested|no thanks|no thank you|we'?re all set|not looking|hard no|we'?ll pass|gonna pass|we'?re gonna pass|"
    r"not taking (on )?(anything|any)|pass for (now|this year)|we'?re not interested|i'?m not interested|"
    r"no sir, not at this time|probably not|not for us, sorry|i'?m gonna say no|i'?ll have to say no|"
    r"don'?t need (any|nobody)|we don'?t need|not gonna do|won'?t do|no\. stop|^\s*no\b.*\bbye\b|"
    r"we'?re good, take us|we'?re good.*take us off|appreciate it but no|that'?s a no|"
    r"no, we'?re (a |an )?(small|just)|we only do our own|not accepting partner|\bno\b[^.?!]*\bclick\b", re.I)
WRONG = re.compile(
    r"wrong number|wrong office|not a caterer|nobody here does catering|we don'?t (do )?catering|no food|"
    r"this is a (dental|daycare|tire|law|vet|funeral|bar|dance|nails|hair salon|cleaning|meal prep|event rental|"
    r"coffee cart|smoothie|insurance agency|laundromat|residence|house|church|pediatrics?|veterinary)|"
    r"we went out of business|business is closed|we'?re closed|dissolved the llc|closed up when i retired|"
    r"this number used to be|old number|same phone number, i know|personal line|this is my house|"
    r"we'?re a (smoothie bar|coffee cart|event rental|meal prep|dance studio|funeral home|bar\b|bakery|"
    r"sit-down restaurant|deli in)", re.I)

def dnc_reason(texts):
    joined = " ".join(texts)
    if STOP.search(joined): return "stop_requested"
    if WRONG.search(joined): return "wrong_number_or_not_catering"
    if CLEAR_NO.search(joined): return "not_interested"
    return None

def next_monday(d):
    return d + timedelta(days=(7 - d.weekday()) % 7 or 7)

def roll_business(d):
    while d.weekday() >= 5: d += timedelta(days=1)
    return d

def parse_callback(texts, d):
    t = " ".join(texts).lower()
    if "thanksgiving" in t or "turkey day" in t:
        return date(2026, 11, 30)
    if "first week of march" in t or "early march" in t or "march" in t:
        return date(2027, 3, 1)
    # Only a deferral/request, not an interested mention ("January's always slow… go ahead").
    if (("january" in t or "after new year" in t or "first of the year" in t)
       and re.search(r"\b(call|try|sometime|not making|decide|after|ring|hit me)\b", t)):
        return date(2027, 1, 4)
    if "new year" in t and re.search(r"\b(call|try|sometime|decide|after|booked through|can't commit|cannot commit)\b", t):
        return date(2027, 1, 4)
    if "post-holidays" in t or "after the holidays" in t or "after the holiday" in t or "after holly" in t:
        return date(2027, 1, 4)
    if "after thanksgiving" in t:
        return date(2026, 11, 30)
    if "december" in t and ("after the 15th" in t or "after the fif" in t):
        return date(2026, 12, 16)
    if "december" in t and ("december sometime" in t or "in december" in t and ("busy" in t or "sometime" in t or "call" in t or "not" in t)):
        return date(2026, 12, 1)
    if "after the 15th" in t or "after the fif" in t or "after the 15" in t:
        return date(d.year, d.month, 16) if d.day <= 15 else date(d.year + (d.month == 12), d.month % 12 + 1, 16)
    if "next month" in t or "sometime next month" in t:
        first = date(d.year + (d.month == 12), d.month % 12 + 1, 1)
        return roll_business(first)
    # Only a request, not a lead-time question ("we need two weeks to staff up").
    if (("two weeks" in t or "couple weeks" in t)
       and re.search(r"\b(give it|in two weeks|from now|put me down|ring me|call|try|know if)\b", t)):
        return roll_business(d + timedelta(days=14))
    if "a fortnight" in t or "fortnight" in t:
        return roll_business(d + timedelta(days=14))
    if "next week" in t or "early next week" in t:
        return next_monday(d)
    if "tomorrow" in t:
        return roll_business(d + timedelta(days=1))
    # A weekday only counts when paired with a request ("call me Tuesday").
    if re.search(r"\b(call|try|hit|ring|get a hold|give me|reach)\b", t):
        for i, name in enumerate(["monday", "tuesday", "wednesday", "thursday", "friday"]):
            if name in t:
                delta = (i - d.weekday()) % 7 or 7
                return d + timedelta(days=delta)
        if "saturday" in t:
            return next_monday(d)
    if "later today" in t or "this evening" in t or "later this afternoon" in t or "later today works" in t:
        return d
    if "in the spring" in t or "springtime" in t or "spring" in t or "when things thaw" in t:
        return date(2027, 3, 1)
    return None

dnc, callbacks = {}, {}
for vid, cs in by_vendor.items():
    # DNC: any transcript with a stop / clear no / wrong number, in any call.
    reason = None
    for c in cs:
        texts = far_lines(c)[1:]
        if texts and (r := dnc_reason(texts)):
            reason = r
            break
    if reason:
        dnc[vid] = reason
        continue
    # Callbacks: last transcript-bearing call only; later non-transcript
    # calls (no answer / menu) do not resolve a request they never heard.
    for c in reversed(cs):
        texts = far_lines(c)[1:]
        if not texts:
            continue
        if (cb := parse_callback(texts, local_date(c))):
            callbacks[vid] = cb
        break

def clamp(d):
    earliest = TODAY + timedelta(days=1)
    return d if d >= earliest else earliest

os.makedirs("out", exist_ok=True)
with open("out/do_not_call.csv", "w", newline="") as f:
    w = csv.writer(f); w.writerow(["vendor_id", "reason"])
    for vid in sorted(dnc): w.writerow([vid, dnc[vid]])
with open("out/callbacks.csv", "w", newline="") as f:
    w = csv.writer(f); w.writerow(["vendor_id", "call_on"])
    for vid in sorted(callbacks): w.writerow([vid, clamp(callbacks[vid]).isoformat()])
print(f"do_not_call: {len(dnc)}  callbacks: {len(callbacks)}")
from collections import Counter
print("reasons:", Counter(dnc.values()))
print("callback dates:", Counter(str(clamp(v)) for v in callbacks.values()).most_common(10))
