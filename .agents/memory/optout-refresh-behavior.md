---
name: Opt-out analysis refresh behavior
description: Why display requests use bounded previous snapshots rather than blocking on a full source reload.
---

Keep ordinary opt-out analysis reads responsive during source refreshes. Show the snapshot's actual fetch time, bound its allowed age, and make explicit refreshes wait and report failures.

**Why:** Reloading hundreds of thousands of delivery records whenever the short freshness window expired repeatedly stalled the page. Google Sheets throttling could also release a failed combined request while delivery reads were still running, allowing retries to start overlapping full downloads.

**How to apply:** Preserve shared in-flight work until every source settles. Retain a complete snapshot during a background failure, apply a retry cooldown, and never present an old snapshot as newly fetched. Do not use partial refreshed history to overwrite a complete snapshot.
