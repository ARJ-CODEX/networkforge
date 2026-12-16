# Research Notes — NetworkForge

Owner: A.R.J.

## Pattern reused

NetworkForge follows the established FORGE Linux pattern from the earlier Ubuntu apps (SystemForge, MonitorForge, PackageForge, PrivacyForge, BackupForge): Electron shell, pure `core.js` parsers and validators with no I/O, a separate engine layer for system access, sandboxed renderer with context isolation and no Node integration, narrow validated IPC, hamburger navigation with reduced-motion support, in-app guide mirroring `GUIDE.md`, AppImage and Debian packages only, proprietary A.R.J license, and Pro/sponsor as architecture placeholder only. Structure was reused; content is specific to networking.

## Data sources chosen

- Interfaces: `/sys/class/net/*` (MAC, operstate, MTU, speed, carrier, duplex, wireless presence) joined with `/proc/net/dev` counters and the operating system's address list for IPv4/IPv6 with prefix lengths. No command execution needed, so interface data works even where helper tools are missing.
- Gateway: `/proc/net/route` (little-endian hex fields), lowest-metric default route.
- DNS: `/etc/resolv.conf` nameservers and search domains, validated as IPs/hostnames before display.
- Sockets: `ss -tuanpH` as the primary source (one combined invocation so the Netid column is present), with `/proc/net/{tcp,tcp6,udp,udp6}` parsing as fallback and for inode-based owner matching. Owners are resolved by scanning `/proc/<pid>/fd` socket links, which naturally limits detail to the current user's processes without administrator rights.
- Wi-Fi: wireless presence from `/sys/class/net/*/wireless` or `phy80211`; network list from `nmcli` terse output (escaped-colon aware), link detail from `iw dev <iface> link`. Absence of hardware or tools is reported plainly.
- Tools: `ping` and `traceroute`/`tracepath` as fixed-argument child processes with strict host validation, bounded counts/hops, timeouts, output caps, and cancellation; DNS via the system resolver with a record-type allowlist and 10-second timeout.
- Public IP: deliberately omitted, because it requires contacting an outside service.

## Security decisions

- No shell anywhere: commands run with fixed argument arrays (`shell: false`), and validated hosts can never begin with `-`, so they cannot be read as options.
- Host validation rejects shell metacharacters, whitespace, URL forms, zone identifiers, and near-miss IPs before anything runs; hostile-input tests cover these classes.
- Renderer CSP is `connect-src 'none'`; the only network traffic the app can cause is the ping, DNS, and traceroute requests the user starts in Tools, executed in the main process.
- No privileged actions: nothing requests administrator rights, and other users' process owners are labelled not visible.
- Every child process is tracked, time-bounded, output-capped, cancellable by job id, and killed on quit; the sampling loop is single-flight so timers never stack.
- Report export is generated in the main process from fresh system data, never from renderer-supplied content.

## Rust decision

Measured and deferred; see `docs/RUST_ASSESSMENT.md`. At realistic socket counts, helper process spawn costs more than the JavaScript parse it would replace.
