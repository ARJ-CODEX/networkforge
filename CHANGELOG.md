# Changelog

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
