# NetworkForge

FORGE brand. Owner and author: A.R.J. Official GitHub: https://github.com/ARJ-CODEX — repository: https://github.com/ARJ-CODEX/networkforge

NetworkForge is a native Ubuntu/Linux network monitor and toolset by A.R.J, published under the FORGE brand.

It shows every network interface with IPv4/IPv6 addresses, MAC address, state, MTU, and link speed when the hardware reports it; live download and upload rates with a history chart; the default gateway and configured DNS servers; listening TCP/UDP ports with the owning process where visible; an active-connections summary; Wi-Fi details when wireless hardware is present; and validated ping, DNS lookup, and traceroute tools with cancellation.

## Install

Downloadable native packages only (no web/PWA release):

- **AppImage:** make executable (`chmod +x NetworkForge-*.AppImage`) and run it.
- **Debian package:** `sudo apt install ./NetworkForge-*.deb`

Verify downloads against `SHA256SUMS.txt` in the release folder: `sha256sum -c SHA256SUMS.txt`. Packages are unsigned; the checksums are the integrity check.

## Features

- Overview cards, traffic history chart (300 samples), text/JSON report export
- Interfaces: addresses with prefix lengths, rates, totals, packets, errors, dropped packets, detail panel
- Listening ports: search, TCP/UDP filter, reachability label, owning process for your own processes
- Active connections summarised by state and protocol, established connections listed
- Wi-Fi networks with signal, security, and frequency when hardware and tools are available; honest message otherwise
- Tools: ping (1–20 packets, cancellable), DNS lookup (A, AAAA, CNAME, MX, TXT, NS), traceroute/tracepath (cancellable, graceful message when neither is installed)
- Public IP lookup deliberately omitted: it would require contacting an outside service
- Hamburger navigation with Back and Close, keyboard access, visible focus, reduced-motion support, readable type
- No telemetry and no background network traffic; settings stored locally only
- No administrator rights requested, no network settings changed, no orphaned timers or helper processes on close

## How it reads the system

Standard Linux files (`/proc/net/dev`, `/proc/net/route`, `/proc/net/{tcp,tcp6,udp,udp6}`, `/sys/class/net`, `/etc/resolv.conf`) plus fixed system commands (`ss`, `ping`, `traceroute`/`tracepath`, `nmcli`, `iw`) run with validated argument arrays and no shell. Host input for the tools is validated strictly, so shell characters and option-like input are rejected before anything runs. The renderer is sandboxed with context isolation, no Node integration, a narrow IPC bridge, and `connect-src 'none'`.

## Documentation

See `GUIDE.md` for the full user guide (also available inside the app), `docs/RUST_ASSESSMENT.md` for the measured Rust decision, `docs/LESSONS.md` for engineering lessons, and `RELEASE_NOTES.md` for release details.

## Pro and sponsorship

A Pro tier is planned architecture only in this release: no Pro checkout or license activation is active. You can support A.R.J voluntarily through the coffee icon in the app, which opens the official donate page: https://arj-donate.pages.dev. No feature is locked behind a donation.

## Contributors

Verified bug reporters may opt in to be credited by name and GitHub profile as development contributors (see `CONTRIBUTORS.md`). A.R.J remains the owner. No credit is added without verification and explicit consent.

## License

Proprietary A.R.J License. See `LICENSE`. Copyright (c) A.R.J. All rights reserved.

## Version 1.0.4 — A.R.J links update

Three circular A.R.J link icons (GitHub, A.R.J apps home, and the coffee
donate icon) now sit in the menu footer above © A.R.J, with no bottom
footer bar. You can support A.R.J voluntarily through the coffee icon in the app, which opens the official donate page: https://arj-donate.pages.dev. No feature is locked behind a donation.

## Version 1.0.3 — deep hardening

Tool runs are concurrency-gated with duplicate job IDs rejected, output
caps are exact, and split multi-byte UTF-8 survives pipe chunking. IPv6,
port, and Wi-Fi parsing were hardened, settings saves commit only after
an atomic rename with rollback on failure, and exports report success
only after the write completes. The renderer gained a trusted-sender IPC
guard, permission denial, and blocked webview attachment and redirects.

## Version 1.0.2 — scrollability fix

The navigation drawer now scrolls vertically, so every menu item stays reachable in short windows and at larger font sizes.

## Version 1.0.1 — closing and unsaved changes

Closing the NetworkForge window always asks **Stay** or **Exit** first, so the
app never closes by accident from its main screen. The question is
stronger when there are unsaved changes or work is running, and choosing
Stay leaves everything untouched. Internal Back/navigation is immediate
unless unsaved data or a running operation would be lost. Running ping, DNS, or traceroute tools are called out in the exit question and are stopped only after you confirm Exit.
After you confirm Exit, NetworkForge stops its own helper processes and waits
for cleanup, so no zombie or orphaned processes are left behind. Saved
data and settings are preserved.

Download NetworkForge 1.0.4 (AppImage or .deb, Linux x86_64, unsigned) from
the official releases page:
https://github.com/ARJ-CODEX/networkforge/releases — verify your download
against the published `SHA256SUMS` before installing.
