# Lessons — NetworkForge

Owner: A.R.J. Mistakes found while building and testing, with their fixes, recorded so they are not repeated.

## 1. Icon sheen erased the frame fill (alpha replacement)

The first icon used `img.paste(sheen, mask)` for the gloss layer. PIL paste with a mask interpolates every band, including alpha, so the sheen's near-zero alpha replaced the glossy black frame's alpha and the frame became transparent (only 17% of pixels opaque). The icon check script caught it via the opaque-content threshold under launcher masks. Fix: clip the sheen alpha with `ImageChops.multiply`, then `alpha_composite`. Lesson: always verify opaque fraction and centre/frame pixels programmatically; a contact sheet alone can look plausible on a dark backdrop. The same paste pattern exists in earlier icon scripts and should be checked there.

## 2. `ss` omits the Netid column for a single protocol

The first engine ran `ss -tanpH` and `ss -uanpH` separately. With one protocol selected, `ss` drops the leading `tcp`/`udp` Netid column, so every line failed the parser's protocol check and the app reported zero listening ports while real listeners existed. Unit tests with hand-written `tcp LISTEN ...` samples passed; only the real-socket simulation caught it. Fix: one combined `ss -tuanpH` invocation, which keeps the Netid column. Lesson: parser fixtures must be captured from the exact command and flags the app runs, and a real-data simulation is mandatory for system-table parsers.

## 3. `ss` state names differ from `/proc` state names

`ss` prints `ESTAB` and UDP `UNCONN`; `/proc/net` parsing produced `ESTABLISHED` and UDP `LISTEN`. Owner matching keyed on state therefore missed UDP owners (PID showed as null in simulation). Fix: normalise `ESTAB` to `ESTABLISHED` and UDP `UNCONN` to `LISTEN` in `parseSs`, so both sources share one vocabulary. Lesson: when merging two system sources, normalise enums at the parser boundary, not at each use site.

## 4. Owner scanning dominated snapshot cost

Filling process owners by scanning every `/proc/<pid>/fd` on each refresh made snapshots average about 379 ms under load in simulation. Fix: cache the inode-owner map for 5 seconds and only scan when a listening row actually lacks an owner. Average snapshot time fell to about 120 ms under the same shared load. Lesson: measure the whole snapshot, not just parsing; filesystem traversal, not text parsing, was the hot path (see `docs/RUST_ASSESSMENT.md`).

## 5. Validator edge cases found by hostile-input tests

`:::1` was accepted as IPv6 (the `::` count check saw one occurrence in `:::`), and an empty DNS record type silently defaulted to `A`. Fix: reject `:::` explicitly, and only default the DNS type when it is absent, not empty. Lesson: hostile-input tables should include near-miss forms of valid input, not only shell metacharacters.

## 6. Benchmark output must include the safety cap

The first Rust benchmark run reported an output mismatch at 100,000 sockets because the JavaScript parser caps at 16,384 rows and the Rust helper did not. Fix: apply the identical cap in Rust. Lesson: "identical output" includes safety limits; a benchmark that ignores them measures a different program.

## 7. Environment limits are product behaviour, not test failures

In the build container, ICMP sockets are refused (`ping: socket: Operation not permitted`, `ping_group_range` excludes the user) and neither traceroute nor tracepath is installed. The app reports both plainly, and the simulation asserts the honest message rather than a fake success. Lesson: tools that depend on host capabilities need a designed unavailable state, tested as a first-class path.

## 8. Card values wrapping mid-address

The overview screenshot showed `192.168.` / `1.1` wrapping inside stat cards. Fix: wider card minimum (184 px), slightly smaller value type (27 px), and `word-break: keep-all` for card values, verified by the overflow checks at five widths plus a large-font pass. Lesson: inspect a real screenshot; overflow checks alone do not catch ugly-but-legal wrapping.

## 9. Debian packaging needs a disk-backed TMPDIR in this environment

The first `.deb` build failed inside fpm's tar step because `/tmp` here is a 512 MB tmpfs shared with parallel builds; staging a ~300 MB unpacked app plus its xz archive does not fit reliably. Fix: build with `TMPDIR` pointing at a workspace directory on disk. A second attempt then hit a self-imposed 900-second timeout under heavy parallel load (load average above 10); building the `.deb` alone with a longer budget succeeded. Lesson: packaging failures should first be checked against tmpfs size and machine load before suspecting the app configuration.

## Back law (2026-12-17)

- **Lesson:** NetworkForge closed its window with no Stay/Exit question, so a stray
  close could discard unsaved work or stop a running operation silently, and
  child-process cleanup on quit was fire-and-forget.
- **Fix:** the main process intercepts window `close` (`back-law.js`),
  asks Stay / Exit (stronger wording when the renderer reports unsaved
  changes or running work, or the main process knows work is running), and
  after a confirmed Exit runs cleanup and awaits it (SIGTERM, bounded wait,
  then SIGKILL for survivors) so no zombie/orphaned processes remain.
  Internal Back/navigation is immediate unless unsaved data or a running
  operation would be lost. Smoke/simulation runs bypass the prompt.
- **Reuse:** keep the renderer dirty/running report honest whenever a new
  editor or long operation is added, and cover the guard with
  `tests/back-law.test.mjs`.

## GameBoost-pattern audit (2026-12-17)

- **Spawn settle/kill:** engine `run()` settled only on `close` and
  timeout/cancel/kill-all signalled only the direct child, so a
  grandchild inheriting the pipe could hang ping/traceroute and survive
  as an orphan. Fix: `detached: true` process groups, `killChildTree`
  group kill, `watchChildExit` exit-grace settle, hard settle after
  timeout. The cancel escalation timer and the DNS timeout no longer
  use `unref()`, which could silently never fire while quitting.
- **CSP inline styles:** the Wi-Fi signal bar used
  `style="width:…%"` in `innerHTML`, which `style-src 'self'` blocks, so
  every signal bar rendered at 100%. The width now travels in
  `data-pct` and is applied through CSSOM (`fill.style.width`); CSP was
  not weakened. Verified in Electron: inline width computed to the
  stylesheet default, CSSOM width computed to the exact percentage.
- **Checked, not present:** no crash-recovery journal or auto-revert
  timer; no renderer-supplied filesystem paths (interface names and
  hosts are strictly validated, system files are fixed paths); no
  multi-item read-back verification that samples only the first item.

## Visual overflow audit (2026-12-17)
- **Bug:** a full IPv6 address in the DNS stat card overflowed the card at
  every size (`word-break:keep-all` on `.card .value`), and a long process
  name in the overview port list pushed past the viewport at 1024px (flex
  row children keep automatic min-width).
- **Fix:** card values `overflow-wrap:anywhere` + tabular numbers (wrap only
  when needed), `.list-row>*{min-width:0;overflow-wrap:anywhere}`, grid
  tracks `minmax(min(184px,100%),1fr)`. Regression harness:
  `tools/ui-overflow.js` with the extended hostile stub
  (`tools/ui-stub-preload.js`), every view at 800x600/1024x768/1280x800
  plus 22px root font; screenshots of failures under
  `desktop-overflow-audit-2026-12-17-shots/networkforge/`.

## Permanent-test audit (2026-12-17, group C)

- **Fixed settings temp name** (`settings.json.tmp`) let concurrent
  saves clobber each other / follow a planted symlink. Fix: unique
  exclusive (`wx`) temp per save, as MonitorForge already had.
- **Snapshot race + silent caps:** concurrent snapshots interleaved the
  rate baseline (now main-process single-flight, verified by a real
  engine test); established-connection list cap (512) and socket row
  cap (8192) now carry truncated flags shown in the UI.
- **Focus destroyed by periodic rerender:** interface cards and the
  detail Close button lost focus every sample. Fix: capture/restore
  focus identity; detail panel signature-guarded.
