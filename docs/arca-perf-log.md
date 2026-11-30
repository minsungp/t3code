# Arca desktop performance log

Packaged `--target dir` builds on the Mac Studio (console user), `scripts/arca-startup-bench.mjs`,
7 runs per cell after one unmeasured seeding launch. Times in ms from process spawn. Cold = `purge`
+ compile cache removed. "interactive" = first enabled text input that is on top (hit-tested).
Upstream = packaged build of merge base `1ebd217d0d` (T3 Code 0.1.13), built and measured in the same session.

Targets: warm first paint ≤ 500 with no blank frame; first interactive ≥ 30% faster than upstream, cold and warm.

## Baseline (2026-11-30)

| App | Mode | paint p50 [min–max] | interactive p50 [min–max] | server ready p50 [min–max] |
| --- | --- | --- | --- | --- |
| Upstream T3 | warm | 427 [397–451] | 1106 [1095–1122] | 819 [809–823] |
| Arca (arca/features) | warm | 414 [387–441] | 1083 [1063–1196] | 807 [793–900] |
| Upstream T3 | cold | 1681 [1514–1839] | 2445 [2274–2745] | 2090 [1916–2384] |
| Arca (arca/features) | cold | 1669 [1628–2331] | 2325 [2255–2886] | 2004 [1909–2515] |

Where the time goes (warm, Arca, desktop + server traces): Electron `app ready` at about +4 ms from
`desktop.startup`; window created at +79–138; backend spawned at +65; server process takes about 280 ms
before its first span (Node boot and module load), `server.startup` at about +460, `backend ready`
at about +520–590. The renderer paints the boot shell at about 400 ms. The root route's `beforeLoad`
awaits the server auth gate, so the app stays on the boot shell until the server answers and the
shell bootstraps, which puts first interactive about 270 ms after backend ready.

## Attempts

| # | Change | before p50 (warm / cold interactive) | after p50 | kept? |
| --- | --- | --- | --- | --- |
| 1 | Instant Home: paint Home from the last snapshot in its own root before the server answers; hand over to the real Home | 1083 / 2325 | 521 / 2038 | kept (#6) |
| 2 | Skip forking the backend-recovery helper when no record was left behind (a clean quit leaves none) | 523 / 1811 | 487 / 1685 | kept |

Attempt 1, same session, upstream rebuilt alongside (ms, p50 [min–max], raw):

| App | Mode | paint | interactive | server ready |
| --- | --- | --- | --- | --- |
| Upstream T3 | warm | 415 [400–441] | 1079 [1068–1101] `1101 1081 1068 1079 1069 1097 1077` | 799 [779–809] |
| Arca | warm | 415 [399–442] | **521** [513–544] `544 518 521 524 537 513 519` | 809 [796–820] |
| Upstream T3 | cold | 1992 [1725–2138] | 2746 [2395–2859] `2395 2785 2786 2859 2489 2746 2406` | 2328 [2049–2503] |
| Arca | cold | 1905 [1600–2145] | **2038** [1755–2271] `2271 2038 1851 2082 2028 1755 2203` | 2329 [2020–2533] |

Warm interactive −52% vs upstream; cold −26% (target −30% not met yet). 15 of 16 measured launches reached the instant Home
text box first; one cold launch reached the real Home first. Server-ready is unchanged, as expected: the change only stops the
first screen waiting for it. Cold is now dominated by the renderer loading its code (instant Home paints when the entry chunk has run).

Attempt 1 re-measured on the exact PR commit (`fa60e7e5b9`, rebased on `arca/main` after #5), new session:

| App | Mode | paint | interactive | server ready |
| --- | --- | --- | --- | --- |
| Upstream T3 | warm | 437 [399–443] | 1092 [1080–1097] `1087 1095 1092 1080 1083 1094 1097` | 799 [787–803] |
| Arca | warm | 434 [404–443] | **517** [508–529] `517 517 508 511 524 529 519` | 801 [800–835] |
| Upstream T3 | cold | 1640 [1473–1684] | 2288 [2159–2348] `2289 2288 2159 2291 2348 2264 2266` | 1948 [1837–2025] |
| Arca | cold | 1636 [1492–1842] | **1783** [1622–1985] `1829 1783 1749 1834 1622 1985 1764` | 1970 [1802–2203] |

Warm −53%, cold −22% (cold varies between sessions; both sessions put Arca well below upstream). 0 renderer exceptions on launch.

Attempt 2, same session, upstream + attempt 1 + attempt 2 side by side (ms, p50 [min–max], raw):

| App | Mode | paint | interactive | server ready |
| --- | --- | --- | --- | --- |
| Upstream T3 | warm | 442 [400–446] | 1094 [1083–1103] `1084 1095 1083 1103 1094 1083 1096` | 808 [790–816] |
| Arca, attempt 1 | warm | 403 [397–442] | 523 [520–532] `526 520 523 520 532 523 523` | 801 [798–809] |
| Arca, attempt 2 | warm | **382** [362–405] | **487** [475–504] `489 487 484 484 475 504 493` | 771 [752–790] |
| Upstream T3 | cold | 1688 [1548–1767] | 2345 [2230–2387] `2387 2354 2370 2278 2345 2264 2230` | 2009 [1887–2043] |
| Arca, attempt 1 | cold | 1679 [1601–1727] | 1811 [1739–1856] `1739 1852 1811 1821 1801 1856 1795` | 1973 [1919–2151] |
| Arca, attempt 2 | cold | **1560** [1476–1624] | **1685** [1618–1767] `1685 1618 1712 1767 1658 1652 1694` | 1859 [1818–2001] |

Attempt 2 vs attempt 1: warm −7%, cold −7%; warm ranges do not overlap. Against upstream: warm interactive −55%, cold −28%.
The recovery helper (`fork` of `DesktopBackendRecoveryWorker.cjs`, about 50 ms) sat on the critical path before the backend spawn.
Cold phase split (3 runs): Electron reaches our main code at ≈1170–1290 ms, window created ≈1440–1590, instant Home ≈1700–1840;
more than half of a cold launch passes before any Arca or T3 code runs.
