# NetworkForge 1.0.6

Usage, LAN, and quality update. Native Linux desktop application:
AppImage and .deb (x64), unsigned; verify downloads against SHA256SUMS.

- Persistent daily and monthly data usage per interface, stored only
  on this device and counted only while NetworkForge is running, on
  the local calendar. Monthly data caps per interface with in-app
  alerts at 80% and 100%; caps warn only and never block traffic.
- Local network devices from the neighbour cache, with no active
  scanning and no outside lookup, plus Wake-on-LAN for listed, saved
  (up to 32), or typed MAC addresses.
- Gateway connection-quality history: opt-in latency, jitter, and
  loss sampling to the local gateway, with chart and summaries.
  Sampling is off by default and nothing leaves the local network.
- Existing settings and user data are preserved. You can support
  A.R.J voluntarily through the coffee icon in the app, which opens
  the official donate page: https://arj-donate.pages.dev. No feature
  is locked behind a donation.

## Assets

- `NetworkForge-1.0.6-linux-x86_64.AppImage`
- `NetworkForge-1.0.6-linux-amd64.deb`
- `RELEASE_NOTES.md`
- `SHA256SUMS` — verify downloads against these checksums.

---

# NetworkForge 1.0.5

Credit-text update. Native Linux desktop application: AppImage and
.deb (x64), unsigned; verify downloads against SHA256SUMS.

- Removed the "By A.R.J" credit text from the interface. The three
  circular A.R.J link icons (GitHub, A.R.J apps home, and the coffee
  donate icon) and © A.R.J remain in the menu footer, with no bottom
  footer bar. Existing settings and user data are preserved.
- You can support A.R.J voluntarily through the coffee icon in the app, which opens the official donate page: https://arj-donate.pages.dev. No feature is locked behind a donation.

## Assets

- `NetworkForge-1.0.5-linux-x86_64.AppImage`
- `NetworkForge-1.0.5-linux-amd64.deb`
- `RELEASE_NOTES.md`
- `SHA256SUMS` — verify downloads against these checksums.

---

# NetworkForge 1.0.4

A.R.J links update by A.R.J. Native Linux desktop application: AppImage and
.deb (x64), unsigned; verify downloads against SHA256SUMS.

- Three circular A.R.J link icons (GitHub, A.R.J apps home, and the
  coffee donate icon) now sit in the menu footer above © A.R.J,
  with no bottom footer bar. Existing settings and user data are
  preserved.
- You can support A.R.J voluntarily through the coffee icon in the app, which opens the official donate page: https://arj-donate.pages.dev. No feature is locked behind a donation.

## Assets

- `NetworkForge-1.0.4-linux-x86_64.AppImage`
- `NetworkForge-1.0.4-linux-amd64.deb`
- `RELEASE_NOTES.md`
- `SHA256SUMS` — verify downloads against these checksums.

---

# NetworkForge 1.0.3

Deep-hardening release by A.R.J (2026-12-25). Native Linux desktop
application: AppImage and .deb (x64), unsigned; verify downloads
against SHA256SUMS.

- Tool runs are concurrency-gated and duplicate job IDs are rejected, so
  a running ping or traceroute always stays cancellable; output caps are
  exact and split multi-byte UTF-8 (SSIDs, process names) survives pipe
  chunking.
- IPv6, listening-port, and Wi-Fi parsing hardened: peer ports are never
  NaN, escaped SSIDs parse correctly, and a failed probe is never shown
  as a 0 ms / OK reading.
- Settings saves are serialized and commit only after an atomic rename;
  report exports are atomic and success is reported only after the write
  completes, with failures reported honestly.
- Stronger renderer hardening: trusted-sender IPC guard, permission
  denial, webview attachment and redirects blocked.
- History and list rendering are capped, duplicate history samples are
  avoided, and keyboard focus is preserved across refreshes.

Downloads:
- `NetworkForge-1.0.3-linux-x86_64.AppImage` — `chmod +x` and run.
- `NetworkForge-1.0.3-linux-amd64.deb` — `sudo apt install ./NetworkForge-1.0.3-linux-amd64.deb`.
- Verify with `sha256sum -c SHA256SUMS` before installing.

---

# NetworkForge 1.0.2

Scrollability-fix release by A.R.J (2026-12-18). Native Linux desktop
application: AppImage and .deb (x64), unsigned; verify downloads
against SHA256SUMS.

- The navigation drawer now scrolls vertically, so every menu item stays reachable in short windows and at larger font sizes.
- Found by the 2026-12-18 scrollability audit of all released apps and
  re-tested after the fix.

## Honest limitations

- Builds are not code-signed (unsigned); the SHA-256 checksums are the
  integrity check.
- Not yet tested on a real Ubuntu desktop; verification was automated
  tests plus packaged-build checks in the build environment.

---

# NetworkForge 1.0.1

Back-law release by A.R.J. Native Linux desktop application: AppImage and
.deb (x64), unsigned; verify downloads against SHA256SUMS.

- Closing the window now asks Stay / Exit first, with stronger wording when
  unsaved changes or a running operation would be lost.
- Internal Back/navigation is immediate unless unsaved data or a running
  operation is at stake, then it asks with clear Keep/Discard options.
- A confirmed exit runs cleanup and waits for helper processes to end, so
  no zombie or orphaned processes remain. Saved data and settings are
  preserved.

- Tool processes (ping, traceroute) run in their own process group and
  are killed as a group on timeout, cancel, and exit; no grandchild can
  hang a tool or be left orphaned.
- Fixed the Wi-Fi signal bars, which always rendered full because the
  content security policy blocked their inline width; widths are now
  applied through CSSOM without weakening the policy.

- Permanent-test audit: settings saves use unique exclusive temp files, snapshots are single-flight, socket/interface caps report truncation, and refresh preserves keyboard focus.

---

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
