'use strict';
/* NetworkForge in-app guide by A.R.J. Mirrors GUIDE.md. */
window.NETWORKFORGE_GUIDE = [
  ['Install and start',
   'AppImage: make the file executable (chmod +x NetworkForge-1.0.4-linux-x86_64.AppImage), then run it. ' +
   'Debian package: sudo apt install ./NetworkForge-1.0.4-linux-amd64.deb, then launch NetworkForge from the applications menu. ' +
   'Verify downloads with sha256sum -c SHA256SUMS.txt before installing. Packages are unsigned; the checksums are the integrity check.'],
  ['Overview',
   'Download and upload rates for physical interfaces, default gateway, DNS servers, listening-port and ' +
   'established-connection counts, and a traffic history chart (most recent 300 samples, kept in memory only). ' +
   'Use the interval selector (1–10 seconds) and Pause/Resume in the top bar. Export a full report as text or JSON, or clear the history.'],
  ['Interfaces',
   'Every interface with its state, MAC address, MTU, link speed when the hardware reports it, IPv4 and IPv6 ' +
   'addresses with prefix lengths, current rates, totals since boot, packets, errors, and dropped packets. ' +
   'Select an interface for its detail panel, and close it with the Close button. Loopback is hidden from lists ' +
   'unless you enable it in Settings, and loopback traffic never counts toward headline rates. Counter resets are reported as 0 rather than a false spike.'],
  ['Ports and connections',
   'Listening TCP and UDP ports with the address they bind, whether they are reachable from this device only, ' +
   'all interfaces, or a specific interface, and the owning process when it belongs to you. Ports owned by other ' +
   'users show “owner not visible” because NetworkForge never requests administrator rights. Search by port, process, ' +
   'or address, and filter by protocol. Active connections are summarised by state and protocol, with established connections listed.'],
  ['Wi-Fi',
   'When wireless hardware is present, NetworkForge lists nearby networks with signal strength, security, and ' +
   'frequency, and marks the connected network. When no wireless interface exists, or neither nmcli nor iw is ' +
   'installed, the view says so plainly instead of showing empty data.'],
  ['Tools: ping',
   'Enter a hostname or IP address and a count from 1 to 20, then press Ping. Replies, packet loss, and round-trip ' +
   'times are summarised. Press Cancel ping to stop a running ping; the underlying process is terminated. ' +
   'Hosts are validated strictly, so shell characters and option-like input are rejected before anything runs.'],
  ['Tools: DNS lookup',
   'Enter a hostname, choose a record type (A, AAAA, CNAME, MX, TXT, or NS), and press Look up. The query goes to ' +
   'your configured resolver and times out after 10 seconds.'],
  ['Tools: traceroute',
   'Enter a hostname or IP address and press Trace. NetworkForge uses traceroute when installed, otherwise tracepath, ' +
   'with at most 20 hops. If neither is installed, the view explains that and nothing is installed for you. Cancel stops a running trace.'],
  ['Public IP address',
   'NetworkForge deliberately does not look up your public IP address, because that would require contacting an outside service.'],
  ['Settings and accessibility',
   'Refresh interval, reduced motion, and loopback visibility are saved on this device only. Navigation is via the ' +
   'hamburger menu, with a Back button for the previous view and a Close button in the menu. All controls are keyboard ' +
   'reachable with visible focus, type is sized for readability, and the system reduced-motion preference is respected.'],
  ['Data safety',
   'NetworkForge reads standard Linux system files (/proc, /sys, /etc/resolv.conf) and runs only fixed system commands ' +
   '(ss, ping, traceroute/tracepath, nmcli, iw) with validated arguments and no shell. It sends no network traffic except ' +
   'the ping, DNS, and traceroute requests you start yourself. It requests no administrator rights and changes no network settings. ' +
   'On close, sampling timers stop and every child process is terminated; no zombie or orphaned processes remain.'],
  ['Pro and sponsorship',
   'A Pro tier is planned architecture only in this release: no Pro checkout or license activation is active, and no paid feature is required. ' +
   'You can support A.R.J voluntarily through the coffee icon in the app, which opens the official donate page: https://arj-donate.pages.dev. No feature is locked behind a donation.'],
  ['Troubleshooting',
   'Speed shows “not reported”: the driver or virtual machine does not expose link speed. Owner not visible: the port belongs ' +
   'to another user. Ping refused with a socket error: restricted containers can block ICMP sockets; a normal Ubuntu desktop allows ping. ' +
   'Wi-Fi unavailable: no wireless hardware, or nmcli/iw is missing. Rates read 0 on the first sample: rates need two samples, so wait one interval.'],
  ['Contributors',
   'Verified bug reporters may opt in to be credited by name and GitHub profile as development contributors. ' +
   'A.R.J remains the owner. No credit is added without verification and explicit consent.'],
  ['License',
   'Proprietary A.R.J License. See the LICENSE file in the repository.'],
  ['Closing the app and unsaved changes', 'Closing the NetworkForge window always asks Stay or Exit first, so the app never closes by accident from its main screen. The question is stronger when there are unsaved changes or work is running, and choosing Stay leaves everything untouched. Moving between views is immediate and keeps tool inputs and settings on screen. Running ping, DNS, or traceroute tools are called out in the exit question and are stopped only after you confirm Exit. After you confirm Exit, NetworkForge stops its own helper processes and waits for cleanup, so no zombie or orphaned processes are left behind. Your saved data and settings are preserved.'],
];
