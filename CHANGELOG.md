# Changelog

## 1.0.6

- Persistent daily/monthly data usage per interface with monthly cap alerts at 80% and 100%, counted while running on the local calendar (gaps over 5 minutes re-baseline); counter resets and implausible jumps never create false usage.
- Local network devices from the neighbour cache (no active scanning or outside lookup), Wake-on-LAN, and up to 32 saved wake devices.
- Opt-in gateway connection-quality history (latency, jitter, loss; three small local pings a minute), 1,440-sample bounded history with chart and summaries.
- Usage data stays in one bounded local file with atomic saves; a corrupt file is kept aside and counting restarts honestly.
- Unsigned Linux x86_64 AppImage and .deb; verify the SHA-256 checksums.

## 1.0.5

- Removed the "By A.R.J" credit text from the interface. The three circular A.R.J link icons (GitHub, A.R.J apps home, and the coffee donate icon) and © A.R.J remain in the menu footer, with no bottom footer bar.
- Existing settings and user data are preserved. You can support A.R.J voluntarily through the coffee icon in the app, which opens the official donate page: https://arj-donate.pages.dev. No feature is locked behind a donation.
- Unsigned Linux x86_64 AppImage and .deb; verify the SHA-256 checksums.

## 1.0.4

- A.R.J links update: three circular icons (GitHub, A.R.J apps home,
  and the coffee donate icon) now sit in the menu footer above
  © A.R.J, with no bottom footer bar. You can support A.R.J voluntarily through the coffee icon in the app, which opens the official donate page: https://arj-donate.pages.dev. No feature is locked behind a donation.
- Unsigned Linux x86_64 AppImage and .deb; verify the SHA-256 checksums.

## 1.0.3 — 2026-12-25

- Deep hardening: tool concurrency gates with duplicate job IDs rejected,
  exact output caps, split multi-byte UTF-8 preserved across pipe chunks,
  and whole process groups killed on timeout, cancel, and exit.
- Hardened IPv6, port, and Wi-Fi parsing; peer ports are never NaN and a
  failed probe is never reported as a 0 ms / OK reading.
- Settings saves are serialized and commit only after an atomic rename;
  exports are atomic and report success only after the write completes.
- Trusted-sender IPC guard, permission denial, and blocked webview
  attachment and redirects; report version matches the package version.
- Unsigned Linux x86_64 AppImage and .deb; verify the SHA-256 checksums.

## 1.0.2 — 2026-12-18

- Scrollability fix (2026-12-18 scroll audit): the navigation drawer now scrolls vertically, so every menu item stays reachable in short windows and at larger font sizes.
- Unsigned Linux x86_64 AppImage and .deb; verify the SHA-256 checksums.

## 1.0.1

- Back law: closing the NetworkForge window now asks Stay / Exit first, with
  stronger wording when unsaved changes or a running operation would be
  lost. Internal Back/navigation stays immediate unless unsaved data or a
  running operation is at stake, then it asks with clear options.
- Confirmed exit runs cleanup and waits for helper processes to end, so
  no zombie or orphaned processes remain. Saved data/config preserved.
- Unsigned Linux x86_64 AppImage and .deb; verify the SHA-256 checksums.

- Permanent-test audit: settings saves use unique exclusive temp files, snapshots are single-flight, socket/interface caps report truncation, and refresh preserves keyboard focus.

## 1.0.0

- First release: interfaces with IPv4/IPv6, MAC, state, and speed; live download/upload rates with history chart; default gateway and DNS; listening ports with owning process; active connections summary; Wi-Fi details when hardware and tools are available; validated ping, DNS lookup, and traceroute tools with cancellation; text and JSON report export.
- Native Ubuntu/Linux packages only: AppImage and Debian package (unsigned, with SHA-256 checksums).
