# NetworkForge 1.0.0 — Release Notes

Owner: A.R.J · Brand: FORGE · Platform: Ubuntu/Linux (x64), native installable packages only.

## Downloads
- `NetworkForge-1.0.0-linux-x86_64.AppImage` — `chmod +x` and run.
- `NetworkForge-1.0.0-linux-amd64.deb` — `sudo apt install ./NetworkForge-1.0.0-linux-amd64.deb`.
- Verify with `sha256sum -c SHA256SUMS.txt`.

## Included
- Interfaces with IPv4/IPv6 addresses and prefix lengths, MAC, state, MTU, link speed when reported, live rates, totals, packets, errors, and dropped packets; per-interface detail panel.
- Traffic history chart (300 samples) with pause and 1–10 s refresh intervals; text and JSON report export generated locally.
- Default gateway and configured DNS servers.
- Listening TCP/UDP ports with search, protocol filter, reachability label, and owning process for your own processes; active connections summarised by state and protocol with established connections listed.
- Wi-Fi networks (signal, security, frequency, connected marker) when wireless hardware and nmcli/iw are available; plain explanation otherwise.
- Tools: ping (validated host, 1–20 packets, cancellable), DNS lookup (A, AAAA, CNAME, MX, TXT, NS), traceroute/tracepath (cancellable; graceful message when neither is installed).
- Public IP lookup deliberately omitted.
- Hamburger navigation with Back and Close, keyboard access, visible focus, reduced-motion support, full in-app guide and `GUIDE.md`.
- Sandboxed renderer, context isolation, no Node integration, narrow validated IPC, no shell execution, CSP `connect-src 'none'`, no telemetry, settings stored locally, single instance, no orphaned timers or helper processes on close.
- Rust assessed and deferred on measured evidence (see `docs/RUST_ASSESSMENT.md`); the JavaScript path is the shipped path.

## Honest limitations
- Packages are unsigned; verify the SHA-256 checksums.
- Link speed, Wi-Fi, and some interface details depend on hardware and drivers exposing them; virtual machines often report less.
- Process owners are visible only for your own processes; NetworkForge never requests administrator rights.
- Ping needs an ICMP socket; restricted containers may refuse it, and the app says so plainly.
- Traceroute needs traceroute or tracepath installed; NetworkForge does not install software.
- Pro/sponsor is architecture placeholder only: no checkout, no wallet address.

## License
Proprietary A.R.J License (see `LICENSE`). Not MIT.
