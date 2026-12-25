# Command delays in match 641

Soupman experienced two long frame gaps early on. Later, he could see smooth animation
while waiting a quarter of a second or more for some commands to be confirmed.
Alex also saw delays. The logs do not time the player's complaint or measure the
first visible response to an input. Local prediction can show an action before confirmation.

## How the match changed

The [network reports](network.csv) contain 119 full windows per player in match 641.
Filter to `elapsed_ms > 9000`, order each player by `match_tick`, and split after 60
windows (about ten minutes). The final two shorter reports stay in the file.
The table shows medians of window values or counts of affected windows.
A window maximum describes the slowest observation in about ten seconds.

| Measurement | Soupman first 60 | Soupman next 59 | Alex first 60 | Alex next 59 |
| --- | ---: | ---: | ---: | ---: |
| Median average snapshot size (bytes) | 4,831.5 | 17,113 | 5,682 | 18,382 |
| Median longest gap between snapshot arrivals (ms) | 141 | 281 | 136.5 | 285 |
| Windows with a snapshot gap over 250 ms | 4 | 43 | 4 | 46 |
| Median longest command confirmation (ms) | 124.5 | 257 | 89.5 | 253 |
| Windows with a command confirmation over 250 ms | 2 | 34 | 0 | 30 |

In 16 of Soupman's last 59 full windows, at least one command took over 300 ms
to confirm. The worst took 354 ms. His longest frame gap across those 59 windows
was 33 ms. In the window ending at 00:13:49 UTC the longest frame gap was just
17 ms despite the 354 ms confirmation. These counts cannot tell us the percentage
of individual commands delayed.

Both players recorded a snapshot gap above 250 ms in 36 of the same 59 late
windows. The paired windows ended within six simulation ticks of each other.
That resolution cannot establish simultaneous stalls. Larger snapshots coincided
with longer gaps, but the game also became busier.

## What the timings rule out

For Soupman, the browser accepted sends within 1 ms of command issue across the
full windows. The server reported at most 8 ms of snapshot queue age, 1 ms in
the snapshot writer and no replaced snapshots. Its median window maximum from
command acceptance to simulation acknowledgement stayed at 32 ms in both periods.
These measurements do not explain the recurring quarter-second delays by themselves.

The client measures `command_issue_to_sim_ack_max_ms` from command issue through
receipt of the simulation acknowledgement. This includes transport and client
processing. Window maxima for different stages can refer to different commands.
Subtracting them would give a misleading estimate of network time.

The next useful trace would pair each snapshot's server write with its client
arrival by tick, then compare gaps against payload size and transport buffering.
For the multi-second freezes, separately trace animation callback delivery
alongside incoming messages and desktop window state. The [frame summaries](performance.csv)
already show that the two symptoms occur at different times.
