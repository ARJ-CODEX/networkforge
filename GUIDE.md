# NetworkForge Guide

NetworkForge (FORGE brand) is a native Ubuntu/Linux network monitor and toolset.

## Install and start

AppImage: make the file executable (chmod +x NetworkForge-1.0.6-linux-x86_64.AppImage), then run it. Debian package: sudo apt install ./NetworkForge-1.0.6-linux-amd64.deb, then launch NetworkForge from the applications menu. Verify downloads with sha256sum -c SHA256SUMS.txt before installing. Packages are unsigned; the checksums are the integrity check.

## Overview

Download and upload rates for physical interfaces, default gateway, DNS servers, listening-port and established-connection counts, and a traffic history chart (most recent 300 samples, kept in memory only). Use the interval selector (1–10 seconds) and Pause/Resume in the top bar. Export a full report as text or JSON, or clear the history.

## Interfaces

Every interface with its state, MAC address, MTU, link speed when the hardware reports it, IPv4 and IPv6 addresses with prefix lengths, current rates, totals since boot, packets, errors, and dropped packets. Select an interface for its detail panel, and close it with the Close button. Loopback is hidden from lists unless you enable it in Settings, and loopback and virtual-interface traffic (container bridges, VM bridges, VPN tunnels) never counts toward headline rates or usage totals, so each byte is counted once on Docker and virtual-machine hosts; virtual interfaces still appear in the list with their own rates. Counter resets are reported as 0 rather than a false spike.

## Usage and LAN

Daily and monthly data usage per interface is stored only on this device and counted while NetworkForge is running, on your local calendar. Traffic while the app is closed is not guessed or back-filled and gaps over 5 minutes re-baseline, and counter resets or implausible jumps count as zero rather than a false spike. Set a monthly cap per interface (0 turns it off); alerts appear in the app at 80% and 100% of the cap, once per level per month, and caps never block traffic. Recent daily totals for all interfaces are listed under the table.

Local network devices come from this computer's neighbour cache (ARP and the neighbour table): NetworkForge does not actively scan, so a device that has not talked to this computer recently may not appear, and no vendor database or outside service is consulted. MAC addresses are labelled factory assigned or locally administered (often randomised). Wake sends one Wake-on-LAN magic packet on the local network to a listed, saved, or typed MAC address; the target must have Wake-on-LAN enabled, and a sent packet cannot confirm the device woke up. Up to 32 wake devices can be saved with names.

Gateway connection quality records latency, jitter, and packet loss to your default gateway. Sampling is off by default; when enabled, three small pings go to the local gateway once a minute while the app is open and not paused, which is negligible on metered links and never leaves the local network. Sample now takes one reading immediately. History keeps the most recent 1,440 samples with average, 95th-percentile, jitter, and loss summaries; the latency chart buckets the whole kept history into at most 240 points, preserving each bucket peak and failure marks, so older samples are not clipped. If there is no gateway, ping is missing, or the gateway does not answer, the view says so plainly and the failed sample is recorded as failed, never as 0 ms.

## Ports and connections

Listening TCP and UDP ports with the address they bind, whether they are reachable from this device only, all interfaces, or a specific interface, and the owning process when it belongs to you. Ports owned by other users show “owner not visible” because NetworkForge never requests administrator rights. Search by port, process, or address, and filter by protocol. Active connections are summarised by state and protocol, with established connections listed.

## Wi-Fi

When wireless hardware is present, NetworkForge lists nearby networks from the NetworkManager cache with signal strength, security, and frequency, and marks the connected network. It never requests a Wi-Fi rescan and refreshes this cached view at most every 30 seconds. When no wireless interface exists, or neither nmcli nor iw is installed, the view says so plainly instead of showing empty data.

## Tools: ping

Enter a hostname or IP address and a count from 1 to 20, then press Ping. Replies, packet loss, and round-trip times are summarised. Press Cancel ping to stop a running ping; the underlying process is terminated. Hosts are validated strictly, so shell characters and option-like input are rejected before anything runs.

## Tools: DNS lookup

Enter a hostname, choose a record type (A, AAAA, CNAME, MX, TXT, or NS), and press Look up. The query goes to your configured resolver and times out after 10 seconds.

## Tools: traceroute

Enter a hostname or IP address and press Trace. NetworkForge uses traceroute when installed, otherwise tracepath, with at most 20 hops. If neither is installed, the view explains that and nothing is installed for you. Cancel stops a running trace.

## Public IP address

NetworkForge deliberately does not look up your public IP address, because that would require contacting an outside service.

## Settings and accessibility

Refresh interval, reduced motion, loopback visibility, and gateway-quality sampling are saved on this device only. Navigation is via the hamburger menu, with a Back button for the previous view and a Close button in the menu. All controls are keyboard reachable with visible focus, type is sized for readability, and the system reduced-motion preference is respected.

## Data safety

NetworkForge reads standard Linux system files (/proc, /sys, /etc/resolv.conf) and runs only fixed system commands (ss, ip, ping, traceroute/tracepath, nmcli, iw) with validated arguments and no shell. It sends no network traffic except the ping, DNS, and traceroute requests you start yourself, Wake-on-LAN packets you send, and gateway quality pings if you enable that sampling. Usage, caps, saved wake devices, and quality history stay in one bounded local file; a corrupt file is kept aside and counting restarts honestly from zero. It requests no administrator rights and changes no network settings. On close, sampling timers stop and every child process is terminated; no zombie or orphaned processes remain.

## Pro and sponsorship

A Pro tier is planned architecture only in this release: no Pro checkout or license activation is active, and no paid feature is required. You can support A.R.J voluntarily through the coffee icon in the app, which opens the official donate page: https://arj-donate.pages.dev. No feature is locked behind a donation.

## Troubleshooting

Speed shows “not reported”: the driver or virtual machine does not expose link speed. Owner not visible: the port belongs to another user. Ping refused with a socket error: restricted containers can block ICMP sockets; a normal Ubuntu desktop allows ping. Wi-Fi unavailable: no wireless hardware, or nmcli/iw is missing. Rates read 0 on the first sample: rates need two samples, so wait one interval.

## Contributors

Verified bug reporters may opt in to be credited by name and GitHub profile as development contributors. A.R.J remains the owner. No credit is added without verification and explicit consent.

## License

Proprietary A.R.J License. See the LICENSE file in the repository.

## Closing the app and unsaved changes

Closing the NetworkForge window always asks Stay or Exit first, so the app never closes by accident from its main screen. The question is stronger when there are unsaved changes or work is running, and choosing Stay leaves everything untouched. Moving between views is immediate and keeps tool inputs and settings on screen. Running ping, DNS, or traceroute tools are called out in the exit question and are stopped only after you confirm Exit. After you confirm Exit, NetworkForge stops its own helper processes and waits for cleanup, so no zombie or orphaned processes are left behind. Your saved data and settings are preserved.
