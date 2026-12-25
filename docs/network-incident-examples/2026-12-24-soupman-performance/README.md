# Soupman and Alex gameplay FPS, December 2026

Soupman reported about 60 FPS. On December 24 the beta render worker completed
59.83–60.01 frames per second across four games. Alex reached about 120 in the same
games. The simultaneous rates rule out a common 60 FPS server ceiling. Soupman's usual
17 ms frame spacing fits a browser paced near 60 Hz. The logs cannot distinguish display
refresh, browser policy, driver settings or other limits.

Mainline had a separate problem. Three gaps of 3.7–4.8 seconds interrupted otherwise
regular frame callbacks. Snapshots kept arriving during these windows. A network outage
or server stall of the same length is unlikely. We cannot identify the cause of the
callback stalls from these counters. [Command delays](command-delays.md) also rose
in the second half of #641 while the renderer continued to average near 60 FPS.

## Match evidence

Times are UTC from public match history. The table uses Fly client performance summaries
that were focused and visible throughout with valid worker counters. For each player,
divide the sum of worker presentations by the sum of elapsed seconds in their qualifying
summaries. Coverage varies by player and can exclude part of a match. The gap column is
Soupman's longest interval between browser callbacks in qualifying summaries.

| Match | Start UTC | Channel and build | Soupman FPS | Alex FPS | Gap (ms) |
| --- | --- | --- | ---: | ---: | ---: |
| #633 | Dec 20 01:48:29 | beta `950606834c9b` | 59.21 | — | 4,817 |
| #634 | Dec 20 02:07:31 | beta `950606834c9b` | 59.84 | — | 233 |
| #636 | Dec 24 23:11:48 | beta `c2e2a1791a4e` | 59.83 | 119.39 | 50 |
| #637 | Dec 24 23:15:53 | beta `c2e2a1791a4e` | 59.94 | 119.76 | 117 |
| #638 | Dec 24 23:36:34 | beta `c2e2a1791a4e` | 60.00 | 119.20 | 17 |
| #639 | Dec 24 23:50:57 | beta `c2e2a1791a4e` | 60.01 | 119.91 | 17 |
| #640 | Dec 24 23:54:57 | mainline `e8b7c2b137f5` | 54.02 | 119.50 | 3,683 |
| #641 | Dec 24 23:56:29 | mainline `e8b7c2b137f5` | 59.43 | 114.66 | 4,750 |

The first two rows provide historical context for Soupman alone. A multi-second gap
already occurred on December 20, so the two mainline matches cannot date its onset.
Soupman's qualifying coverage for #636–639 was about 162, 683, 501 and 101 seconds
respectively. A deliberate pause explains the 31-second snapshot gap in #637.

### Mainline stalls

The short network windows below locate the gaps relative to match start. Each received
303 snapshots. The burst column counts the most snapshots between successive callbacks.
A burst can accumulate when rendering stops while the game continues to process updates.

| Match | Elapsed | Callback gap (ms) | Max snapshot gap (ms) | Burst | Server tick (ms) |
| --- | --- | ---: | ---: | ---: | ---: |
| #640 | 0:10–0:20 | 3,683 | 272 | 112 | 1 |
| #641 | 0:40–0:50 | 4,750 | 90 | 145 | 1 |
| #641 | 8:00–8:10 | 3,950 | 227 | 120 | 3 |

- **#640** had 2,216 presentations in 41.023 seconds. Seven callback intervals exceeded
  33 ms, four exceeded 50 ms and one exceeded 100 ms. That single stall pulled the
  average down to 54.02 FPS even though the 99th percentile fell in the 17 ms bucket.
- **#641** ended December 25 at 00:16:26 UTC. All 19 performance summaries together
  recorded 71,229 callbacks and 71,170 presentations over 1,196.935 seconds (59.46 FPS).
  The 18 qualifying summaries covered 66,972 presentations in 1,126.94 seconds. All 19
  had a 17 ms p99 bucket. Across them 35 gaps exceeded 33 ms, 13 exceeded 50 ms and
  two exceeded 100 ms. The 17 summaries without those two stalls averaged 59.93 FPS.
- In the two affected ten-second windows of #641, callback estimates fell to 31 and
  37 FPS. Maximum measured frame work was only 4 and 8 ms, with reported round trips
  of 47 and 46 ms. Across Soupman's 119 reports longer than nine seconds the median
  reported round trip was 45 ms and the maximum was 346 ms. The longest command issue
  to simulation acknowledgement took 354 ms. The largest snapshot gap was 479 ms.
  There were no reported skipped snapshots or worker failures.

The [network reporter](../../../client/src/match_net_reporter.js) computes short-window
`fpsEstimate` from browser callback intervals. Longer performance summaries track
[worker acknowledgements](../../../client/src/renderer/pixi_worker_host.js) independently.
Neither signal measures physical display scanout. A browser trace during a stall, with
main-thread scheduling, worker timing and GPU activity, would help locate the missing time.

## Independent beta stress tests

The retained Fly search from December 18 through December 24 at 23:56 UTC found four
accepted runs, all on December 23, from two distinct browser device IDs. Each persisted
artifact had an empty user label. The Mac's viewport and pixel ratio fit Alex's live
session, but the evidence cannot establish either tester's identity. In particular,
the Windows result cannot be attributed to Soupman from its 60 Hz estimate.

| Received UTC | Platform | Seconds | Browser callbacks/s | Worker FPS | Worker update median / p95 (ms) |
| --- | --- | ---: | ---: | ---: | ---: |
| 20:20 | macOS Chrome | 5 | 100.30 | 20.78 | 18.3 / 36.1 |
| 20:39 | macOS Chrome | 5 | 119.78 | 47.31 | 13.4 / 17.9 |
| 21:08 | macOS Chrome | 15 | 119.59 | 49.20 | 12.6 / 17.1 |
| 21:46 | Windows Firefox | 15 | 59.60 | 29.74 | 22 / 34 |

The Windows worker spent a median 22 ms on update alone, above the 16.7 ms available
for 60 FPS. Its median present phase took another 5 ms. Of 894 submissions, 446
completed, 446 were superseded and two remained outstanding. None failed. The first
Mac run included a 561 ms update spike in a short sample. Different builds, durations
and display settings make this a poor basis for estimating a speedup.

The [Hellhole benchmark](../../design/client-stress-tests.md) uses a local snapshot
stream with no live WebSocket or server simulation. All four builds used the recording
from `0a6d6005b`, before `9382f5128` added six mining bases. These results illustrate
how callback rate can overstate rendering throughput under load. They cannot explain
the stalls in live games.

## Retained evidence and limits

The mainline extracts [performance.csv](performance.csv) and [network.csv](network.csv)
retain separate time scales. In #640 Soupman is player 2 and Alex is player 1. In #641
Soupman is player 4 and Alex is player 5.
The [stress test extract](stress-tests.json) keeps build revisions, measured durations,
presentation counts, main-thread phases and worker timing distributions. It omits
device identifiers, fingerprints, precise environment details, profiles and artifact
access URLs. This is a summary of several games and unrelated benchmarks. Raw Fly logs
and replays are excluded.
