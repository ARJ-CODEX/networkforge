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
