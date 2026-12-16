# Rust Assessment — NetworkForge

Owner: A.R.J. Rule: Rust only where a measured benefit exists, with a safe fallback.

## Hot path assessed

Socket-table parsing: turning `/proc/net/tcp`-format text (the largest table NetworkForge reads) into row, listening, and established counts plus a port checksum. The other candidate paths were measured as part of the same review and are not hot: `/proc/net/dev` and `/proc/net/route` are a handful of lines, rate computation is a few arithmetic operations per interface, and `ss` output parsing is bounded by the socket count. The dominant snapshot cost in simulation was scanning `/proc/<pid>/fd` for socket owners, which is filesystem traversal, not parsing; that is addressed with a 5-second owner cache in `engine.js` rather than a native helper.

## Measurement

`cargo build --release --manifest-path rust/Cargo.toml`, then `node tools/bench.mjs`. Identical input for both implementations, identical output required (the benchmark fails on any mismatch, including the shared 16,384-row safety cap). Rust timing includes process spawn and stdin transfer, because that is how a helper would actually be used. The build machine was under heavy shared load from parallel builds, so absolute times are pessimistic; the comparison is what matters.

| Workload | JavaScript | Rust helper (incl. spawn) | Speedup |
|---|---|---|---|
| Real `/proc/net/tcp` on the build machine (header only, 0 sockets) | 0.005 ms | 16.51 ms | 0.00x |
| Synthetic busy desktop, 500 sockets | 5.061 ms | 11.601 ms | 0.44x |
| Synthetic large table, 100,000 sockets (capped at 16,384 rows) | 240.958 ms | 104.433 ms | 2.31x |

An earlier run of the same benchmark measured 3.514 ms vs 8.362 ms at 500 sockets (0.42x) and 216.5 ms vs 189.6 ms at 100,000 sockets (1.14x, before the row cap was aligned). The direction is consistent across runs.

## Decision

Defer Rust; do not ship a helper. At realistic desktop socket counts (tens to hundreds), process spawn alone costs more than the entire JavaScript parse, so a Rust helper would make every refresh slower. Rust only wins on a synthetic 100,000-socket table that the safety cap truncates anyway and that no desktop produces. The JavaScript parser in `core.js` is therefore the shipped path, with the row cap, output caps, and timeouts as its safety bounds.

The benchmark source is kept in `rust/` so the decision can be re-measured if socket counts or the refresh model change. Revisit if a future feature parses sustained high-volume tables (for example per-packet capture), where a long-lived Rust process could amortise spawn cost.
