'use strict';
/* NetworkForge renderer by A.R.J. No Node access; narrow preload bridge only.
   All system-supplied strings are escaped before insertion. */
const $ = id => document.getElementById(id);
/* If the preload bridge is missing, every action fails honestly with a
   message instead of throwing and leaving controls dead. */
const api = window.networkForge || {
  reportExitState: () => {},
  snapshot: async () => { throw new Error('the NetworkForge bridge is unavailable'); },
  settingsGet: async () => { throw new Error('the NetworkForge bridge is unavailable'); },
  settingsSet: async () => { throw new Error('the NetworkForge bridge is unavailable'); },
  ping: async () => ({ ok: false, error: 'The NetworkForge bridge is unavailable.' }),
  dns: async () => ({ ok: false, error: 'The NetworkForge bridge is unavailable.' }),
  traceroute: async () => ({ ok: false, error: 'The NetworkForge bridge is unavailable.' }),
  cancel: async () => ({ ok: false }),
  exportReport: async () => ({ ok: false, error: 'The NetworkForge bridge is unavailable.' }),
  usageCap: async () => ({ ok: false, error: 'The NetworkForge bridge is unavailable.' }),
  wakeOnLan: async () => ({ ok: false, error: 'The NetworkForge bridge is unavailable.' }),
  wolSave: async () => ({ ok: false, error: 'The NetworkForge bridge is unavailable.' }),
  wolRemove: async () => ({ ok: false, error: 'The NetworkForge bridge is unavailable.' }),
  qualitySample: async () => ({ ok: false, error: 'The NetworkForge bridge is unavailable.' }),
};
let settings = { intervalMs: 2000, reducedMotion: false, showLoopback: false, qualitySampling: false };
let timer = null, paused = false, busy = false;
let history = [], lastSnap = null, selectedIface = null;
let currentView = 'overview';
const viewStack = [];

function esc(s) {
  return String(s == null ? '' : s).replace(/[&<>"']/g, c =>
    ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}
function fmtBytes(n) {
  if (!Number.isFinite(n) || n < 0) return '0 B';
  const u = ['B', 'KB', 'MB', 'GB', 'TB', 'PB']; let v = n, i = 0;
  while (v >= 1024 && i < u.length - 1) { v /= 1024; i++; }
  return `${v >= 100 || i === 0 ? v.toFixed(0) : v.toFixed(1)} ${u[i]}`;
}
const fmtRate = n => fmtBytes(n) + '/s';
function fmtSpeed(mbps) {
  if (!mbps) return 'not reported';
  return mbps >= 1000 ? `${(mbps / 1000).toFixed(mbps % 1000 ? 1 : 0)} Gb/s` : `${mbps} Mb/s`;
}
let toastTimer = null;
function toast(msg) {
  const t = $('toast'); t.textContent = msg; t.hidden = false;
  clearTimeout(toastTimer); toastTimer = setTimeout(() => { t.hidden = true; }, 4200);
}

/* ---------- Navigation: hamburger drawer, Back stack, Close ---------- */
function showView(name, push = true) {
  if (push && name !== currentView) {
    viewStack.push(currentView);
    if (viewStack.length > 50) viewStack.splice(0, viewStack.length - 50);
  }
  currentView = name;
  document.querySelectorAll('.view').forEach(v => { v.hidden = v.id !== 'view-' + name; });
  document.querySelectorAll('.nav-item').forEach(b =>
    b.classList.toggle('active', b.dataset.view === name));
  $('backBtn').disabled = viewStack.length === 0;
  closeDrawer();
  if (name === 'overview') drawChart();
  if (name === 'usage') drawQualityChart();
}
function openDrawer() {
  $('drawer').hidden = false; $('scrim').hidden = false;
  $('hamburger').setAttribute('aria-expanded', 'true');
  const active = document.querySelector('.nav-item.active') || document.querySelector('.nav-item');
  if (active) active.focus();
}
function closeDrawer() {
  const hadFocus = $('drawer').contains(document.activeElement);
  $('drawer').hidden = true; $('scrim').hidden = true;
  $('hamburger').setAttribute('aria-expanded', 'false');
  // Focus must never be stranded on a hidden nav item (Escape, scrim,
  // and nav clicks all land here).
  if (hadFocus) $('hamburger').focus();
}
$('hamburger').addEventListener('click', () => $('drawer').hidden ? openDrawer() : closeDrawer());
$('drawerClose').addEventListener('click', () => { closeDrawer(); $('hamburger').focus(); });
$('scrim').addEventListener('click', closeDrawer);
$('backBtn').addEventListener('click', () => {
  const prev = viewStack.pop();
  if (prev) showView(prev, false);
});
document.querySelectorAll('.nav-item').forEach(b =>
  b.addEventListener('click', () => showView(b.dataset.view)));
document.querySelectorAll('[data-goto]').forEach(b =>
  b.addEventListener('click', () => showView(b.dataset.goto)));
document.addEventListener('keydown', e => { if (e.key === 'Escape') closeDrawer(); });

/* ---------- Rendering ---------- */
function card(label, value, sub) {
  return `<div class="card"><div class="label">${esc(label)}</div><div class="value">${esc(value)}</div>` +
    `<div class="sub">${esc(sub)}</div></div>`;
}
function visibleIfaces(s) {
  return (s.interfaces || []).filter(i => settings.showLoopback || !i.loopback);
}
function renderSnap(s, { record = true } = {}) {
  lastSnap = s;
  $('subtitle').textContent = `${s.hostname} · network monitor`;
  $('sourceNote').textContent = s.socketNote || (s.socketSource === 'ss' ? 'Socket data: ss + /proc' : 'Socket data: /proc');
  const gw = s.gateway ? `${s.gateway.gateway} via ${s.gateway.iface}` : 'none reported';
  const dnsList = (s.dns && s.dns.nameservers) || [];
  $('statCards').innerHTML = [
    card('Download', fmtRate(s.rxRate), s.headlineBasis || 'physical interfaces'),
    card('Upload', fmtRate(s.txRate), s.headlineBasis || 'physical interfaces'),
    card('Gateway', s.gateway ? s.gateway.gateway : '—', s.gateway ? `via ${s.gateway.iface}` : 'no default route reported'),
    card('DNS', dnsList[0] || '—', dnsList.length > 1 ? `+ ${dnsList.length - 1} more server(s)` : 'configured resolver'),
    card('Listening ports', String(s.listeningTotal != null ? s.listeningTotal : (s.listening || []).length), 'TCP + UDP'),
    card('Established', String(s.connections ? s.connections.established : 0), 'active connections'),
  ].join('');
  $('ifaceSummary').innerHTML = visibleIfaces(s).map(i =>
    `<div class="list-row"><div class="grow"><strong>${esc(i.name)}</strong>
       <div class="muted small">${esc(i.state)} · ↓ ${fmtRate(i.rxRate)} · ↑ ${fmtRate(i.txRate)}</div></div>
     <span class="pill ${i.state === 'up' ? 'up' : 'down'}">${esc(i.state)}</span></div>`).join('')
    || '<p class="muted">No interfaces reported.</p>';
  $('portSummary').innerHTML = (s.listening || []).slice(0, 8).map(p =>
    `<div class="list-row"><div class="grow"><strong>${esc(p.proto.toUpperCase())} ${p.localPort}</strong>
       <div class="muted small addr">${esc(p.localAddress)} · ${esc(p.exposure)}</div></div>
     <span class="muted">${esc(p.process || 'owner not visible')}</span></div>`).join('')
    || '<p class="muted">No listening ports reported.</p>';
  $('sysLine').textContent =
    `Gateway ${gw} · DNS ${dnsList.join(', ') || 'none reported'} · ` +
    `${s.connections ? s.connections.total : 0} sockets tracked · updated ${new Date(s.at).toLocaleTimeString()}`;
  renderInterfaces(s); renderPorts(s); renderWifi(s); renderUsageLan(s);
  if (record) {
    history.push({ at: s.at, rx: s.rxRate, tx: s.txRate });
    if (history.length > 300) history = history.slice(-300);
  }
  if (currentView === 'overview') drawChart();
}
/* Periodic rerenders must not destroy keyboard focus on interface cards
   or the detail Close button: capture identity, restore after rebuild. */
function captureFocus(container) {
  const a = document.activeElement;
  if (!a || !container.contains(a)) return null;
  if (a.dataset && a.dataset.iface) return { sel: `[data-iface="${CSS.escape(a.dataset.iface)}"]` };
  if (a.id) return { sel: '#' + a.id };
  return null;
}
function restoreFocus(container, saved) {
  if (!saved) return;
  const next = container.querySelector(saved.sel);
  if (next) next.focus({ preventScroll: true });
}
function renderInterfaces(s) {
  const savedFocus = captureFocus($('ifaceList'));
  const rows = visibleIfaces(s);
  $('ifaceCount').textContent = `${rows.length} interface(s)`;
  $('ifaceList').innerHTML = rows.map(i => {
    const addrs = (i.addresses || []).map(a =>
      `<div class="addr">${esc(a.family)} ${esc(a.address)}${a.prefixLength == null ? '' : '/' + a.prefixLength}</div>`).join('')
      || '<div class="muted small">No IP address assigned</div>';
    return `<button class="iface-card" data-iface="${esc(i.name)}" aria-label="Details for interface ${esc(i.name)}">
      <span class="head"><span class="name">${esc(i.name)}${i.wireless ? ' · Wi-Fi' : ''}</span>
      <span class="pill ${i.state === 'up' ? 'up' : 'down'}">${esc(i.state)}</span></span>
      ${addrs}
      <span class="muted small">MAC ${esc(i.mac || 'not reported')} · MTU ${i.mtu || '?'} · speed ${fmtSpeed(i.speedMbps)} ·
      ↓ ${fmtRate(i.rxRate)} (total ${fmtBytes(i.rxBytes)}) · ↑ ${fmtRate(i.txRate)} (total ${fmtBytes(i.txBytes)}) ·
      errors ${i.rxErrors + i.txErrors} · dropped ${i.rxDropped + i.txDropped}</span></button>`;
  }).join('') || '<p class="muted">No interfaces reported.</p>';
  document.querySelectorAll('[data-iface]').forEach(b =>
    b.addEventListener('click', () => renderIfaceDetail(b.dataset.iface)));
  restoreFocus($('ifaceList'), savedFocus);
  if (selectedIface) renderIfaceDetail(selectedIface, true);
}
function renderIfaceDetail(name, keep) {
  const i = lastSnap && (lastSnap.interfaces || []).find(x => x.name === name);
  const panel = $('ifaceDetail');
  if (!i) { panel.hidden = true; selectedIface = null; delete panel.dataset.sig; return; }
  selectedIface = name;
  panel.hidden = false;
  const savedFocus = captureFocus(panel);
  const html = `<div class="detail-head"><h2>${esc(i.name)}</h2>
      <button class="btn ghost small" id="ifaceClose">Close</button></div>
    <dl class="kv">
      <dt>State</dt><dd>${esc(i.state)}${i.carrier ? ' · carrier detected' : ''}</dd>
      <dt>MAC address</dt><dd class="addr">${esc(i.mac || 'not reported')}</dd>
      <dt>MTU</dt><dd>${i.mtu || 'not reported'}</dd>
      <dt>Link speed</dt><dd>${fmtSpeed(i.speedMbps)}${i.duplex ? ` · ${esc(i.duplex)} duplex` : ''}</dd>
      <dt>Addresses</dt><dd>${(i.addresses || []).map(a =>
        `<span class="addr">${esc(a.family)} ${esc(a.address)}${a.prefixLength == null ? '' : '/' + a.prefixLength}</span>`).join('<br>') || 'none assigned'}</dd>
      <dt>Download</dt><dd>${fmtRate(i.rxRate)} · total ${fmtBytes(i.rxBytes)} · ${i.rxPackets} packets</dd>
      <dt>Upload</dt><dd>${fmtRate(i.txRate)} · total ${fmtBytes(i.txBytes)} · ${i.txPackets} packets</dd>
      <dt>Errors / dropped</dt><dd>${i.rxErrors + i.txErrors} errors · ${i.rxDropped + i.txDropped} dropped</dd>
    </dl>`;
  if (panel.dataset.sig === html) return;
  panel.dataset.sig = html;
  panel.innerHTML = html;
  restoreFocus(panel, savedFocus);
  $('ifaceClose').addEventListener('click', () => {
    const name = selectedIface;
    panel.hidden = true; selectedIface = null; delete panel.dataset.sig;
    const card = name && document.querySelector(`[data-iface="${CSS.escape(name)}"]`);
    if (card) card.focus({ preventScroll: true });
  });
  if (!keep) panel.scrollIntoView({ block: 'nearest' });
}
function renderPorts(s) {
  const q = $('portSearch').value.trim().toLowerCase();
  const proto = $('portProto').value;
  const rows = (s.listening || []).filter(p => {
    if (proto !== 'all' && p.proto !== proto) return false;
    if (!q) return true;
    return String(p.localPort) === q || String(p.process || '').toLowerCase().includes(q) ||
      String(p.localAddress).toLowerCase().includes(q);
  });
  const listeningTotal = s.listeningTotal != null ? s.listeningTotal : (s.listening || []).length;
  $('portCount').textContent = `${rows.length} of ${listeningTotal} listening` +
    `${s.listeningTruncated ? ` (list capped at ${(s.listening || []).length})` : ''}` +
    `${rows.length > 500 ? ' — showing first 500 matches, refine the search' : ''}`;
  $('portBody').innerHTML = rows.slice(0, 500).map(p => `<tr>
      <td><strong>${p.localPort}</strong></td><td>${esc(p.proto.toUpperCase())}</td>
      <td class="addr">${esc(p.localAddress)}</td><td>${esc(p.exposure)}</td>
      <td>${p.process ? `${esc(p.process)}${p.pid ? ` <span class="muted">(PID ${p.pid})</span>` : ''}` : '<span class="muted">owner not visible</span>'}</td>
    </tr>`).join('') || '<tr><td colspan="5" class="muted">No listening ports match.</td></tr>';
  const c = s.connections || { total: 0, established: 0, listening: 0, byState: {}, byProto: {} };
  const states = Object.entries(c.byState || {}).sort((a, b) => b[1] - a[1])
    .map(([k, v]) => `${esc(k)}: ${v}`).join(' · ');
  $('connSummary').innerHTML =
    `<p>${c.total} sockets · ${c.established} established · ${c.listening} listening` +
    `${states ? `<br><span class="muted small">${states}</span>` : ''}` +
    `${s.establishedTruncated ? `<br><span class="muted small">Established list truncated at 512 of ${s.establishedTotal}.</span>` : ''}` +
    `${(s.established || []).length > 200 ? `<br><span class="muted small">Showing first 200 of ${(s.established || []).length} listed established connections.</span>` : ''}</p>`;
  $('connBody').innerHTML = (s.established || []).slice(0, 200).map(p => `<tr>
      <td>${esc(p.proto.toUpperCase())}</td>
      <td class="addr">${esc(p.localAddress)}:${p.localPort}</td>
      <td class="addr">${esc(p.peerAddress)}:${p.peerPort == null ? '*' : p.peerPort}</td>
      <td>${esc(p.state)}</td></tr>`).join('')
    || '<tr><td colspan="4" class="muted">No established connections reported.</td></tr>';
}
function renderWifi(s) {
  const w = s.wifi || { available: false, networks: [] };
  if (!w.available) {
    $('wifiBody').innerHTML = `<p>${esc(w.note || 'Wi-Fi is not available on this device.')}</p>` +
      '<p class="muted small">Wired and virtual interfaces are shown in the Interfaces view.</p>';
    return;
  }
  const link = w.link && w.link.connected
    ? `<p>Connected to <strong>${esc(w.link.ssid)}</strong>` +
      `${w.link.signalDbm ? ` · signal ${esc(w.link.signalDbm)} dBm` : ''}` +
      `${w.link.txBitrate ? ` · transmit rate ${esc(w.link.txBitrate)}` : ''}</p>` : '';
  const rows = (w.networks || []).map(n => `<div class="list-row">
      <div class="grow"><strong>${esc(n.ssid)}</strong>${n.connected ? ' <span class="pill up">connected</span>' : ''}
        <div class="muted small">${esc(n.security)}${n.frequency ? ` · ${esc(n.frequency)}` : ''}</div></div>
      <span><span class="bar signal" data-pct="${Math.min(100, Math.max(0, n.signal))}"><i></i></span> ${n.signal}%</span>
    </div>`).join('');
  $('wifiBody').innerHTML =
    `<p class="muted small">Wireless interface(s): ${esc((w.interfaces || []).join(', '))}</p>${link}` +
    (rows || `<p>${esc(w.note || 'No nearby networks were reported.')}</p>`);
  // CSP style-src 'self' blocks inline style attributes, so the signal
  // width is applied through CSSOM (element.style), which CSP allows.
  $('wifiBody').querySelectorAll('.bar.signal').forEach(bar => {
    const fill = bar.querySelector('i');
    if (fill) fill.style.width = Math.min(100, Math.max(0, Number(bar.dataset.pct) || 0)) + '%';
  });
}

let lastQualitySamples = [];
const shownCapAlerts = new Set();
function renderUsageLan(s) {
  const usage = s.usage || { summary: { rows: [], recentDays: [] }, wolDevices: [],
    quality: { samples: [], summary: { count: 0 } } };
  for (const a of s.usageAlerts || []) {
    const key = `${a.iface}|${a.month}|${a.level}`;
    if (shownCapAlerts.has(key)) continue;
    shownCapAlerts.add(key);
    toast(`Data cap alert: ${a.iface} reached ${a.percent}% of its monthly cap ` +
      `(${fmtBytes(a.usedBytes)} of ${fmtBytes(a.capBytes)}).`);
  }
  if ($('lanNote')) $('lanNote').textContent = s.lanNote || '';
  const rows = usage.summary.rows || [];
  $('usageBody').innerHTML = rows.map(u => `<tr>
      <td><strong>${esc(u.iface)}</strong></td>
      <td>${fmtBytes(u.todayTotal)}<div class="muted small">↓ ${fmtBytes(u.todayRx)} · ↑ ${fmtBytes(u.todayTx)}</div></td>
      <td>${fmtBytes(u.monthTotal)}<div class="muted small">↓ ${fmtBytes(u.monthRx)} · ↑ ${fmtBytes(u.monthTx)}</div></td>
      <td>${u.capBytes
        ? `${fmtBytes(u.capBytes)} · ${u.capPercent}% <span class="bar cap-bar ${u.capPercent >= 80 ? 'hot' : ''}" data-pct="${Math.min(100, u.capPercent)}"><i></i></span>`
        : '<span class="muted">no cap</span>'}</td></tr>`).join('')
    || '<tr><td colspan="4" class="muted">No usage counted yet. Totals appear as traffic flows while NetworkForge is open.</td></tr>';
  $('usageBody').querySelectorAll('.bar.cap-bar').forEach(bar => {
    const fill = bar.querySelector('i');
    if (fill) fill.style.width = Math.min(100, Math.max(0, Number(bar.dataset.pct) || 0)) + '%';
  });
  const capped = rows.filter(u => u.capBytes && u.capPercent >= 80);
  $('usageAlerts').innerHTML = capped.map(u =>
    `<div class="usage-alert">⚠ ${esc(u.iface)} is at ${u.capPercent}% of its monthly cap ` +
    `(${fmtBytes(u.monthTotal)} of ${fmtBytes(u.capBytes)}).</div>`).join('') +
    (usage.recovered ? '<div class="usage-alert">The saved usage file could not be read and was kept aside; counting restarted from zero.</div>' : '');
  const recent = usage.summary.recentDays || [];
  $('usageRecent').textContent = recent.length
    ? 'Recent days (all interfaces): ' + recent.map(d => `${d.day} ${fmtBytes(d.total)}`).join(' · ')
    : '';
  // Cap interface choices follow live interfaces without stealing focus
  // or resetting a choice the user is about to save.
  const capSel = $('capIface');
  const wanted = rows.map(u => u.iface);
  const current = [...capSel.options].map(o => o.value);
  if (JSON.stringify(current) !== JSON.stringify(wanted)) {
    const keep = capSel.value;
    capSel.innerHTML = wanted.map(n => `<option value="${esc(n)}">${esc(n)}</option>`).join('');
    if (wanted.includes(keep)) capSel.value = keep;
  }
  const savedFocus = document.activeElement && document.activeElement.dataset
    ? document.activeElement.dataset.wake : null;
  $('lanBody').innerHTML = (s.lan || []).map(d => `<tr>
      <td class="addr">${esc(d.ip)}</td>
      <td class="addr">${esc(d.mac || 'not reported')}${d.macKind ? `<div class="muted small">${esc(d.macKind)}</div>` : ''}</td>
      <td>${esc(d.iface || '—')}</td><td>${esc(d.state || 'seen')}</td>
      <td>${d.mac ? `<button class="btn ghost small" data-wake="${esc(d.mac)}">Wake</button>` : ''}</td></tr>`).join('')
    || '<tr><td colspan="5" class="muted">No local devices in the neighbour cache yet. Devices appear after this computer talks to them; NetworkForge does not scan.</td></tr>';
  $('wolSaved').innerHTML = (usage.wolDevices || []).map(d =>
    `<div class="list-row"><div class="grow"><strong>${esc(d.name)}</strong>
       <div class="muted small addr">${esc(d.mac)}</div></div>
     <button class="btn ghost small" data-wake="${esc(d.mac)}">Wake</button>
     <button class="btn ghost small" data-wol-remove="${esc(d.mac)}">Remove</button></div>`).join('');
  document.querySelectorAll('[data-wake]').forEach(b =>
    b.addEventListener('click', () => doWake(b.dataset.wake)));
  document.querySelectorAll('[data-wol-remove]').forEach(b =>
    b.addEventListener('click', async () => {
      const r = await api.wolRemove(b.dataset.wolRemove);
      $('wolMsg').textContent = r.ok ? 'Saved device removed.' : (r.error || 'Could not remove it.');
      if (r.ok) refresh();
    }));
  if (savedFocus) {
    const next = document.querySelector(`[data-wake="${CSS.escape(savedFocus)}"]`);
    if (next && document.activeElement === document.body) next.focus({ preventScroll: true });
  }
  lastQualitySamples = usage.quality.samples || [];
  const q = usage.quality.summary || { count: 0 };
  $('qualityStats').innerHTML = q.count
    ? `<p>${q.count} sample(s) · ${q.failures} failed · average ` +
      `${q.avgMs == null ? 'not available' : q.avgMs + ' ms'} · 95th percentile ` +
      `${q.p95Ms == null ? 'not available' : q.p95Ms + ' ms'} · average jitter ` +
      `${q.avgJitterMs == null ? 'not available' : q.avgJitterMs + ' ms'} · average loss ${q.avgLossPercent}%` +
      `${q.last ? `<br><span class="muted small">Last sample ${new Date(q.last.at).toLocaleString()} to gateway ${esc(q.last.gateway || 'not reported')}: ${q.last.ok ? q.last.avgMs + ' ms' : 'no reply'}</span>` : ''}</p>`
    : '<p class="muted">No quality samples yet. Enable sampling or press Sample now.</p>';
  if (currentView === 'usage') drawQualityChart();
}
function drawQualityChart() {
  const canvas = $('chartQuality'); if (!canvas) return;
  const dpr = window.devicePixelRatio || 1;
  const w = canvas.clientWidth, h = 140;
  if (!w) return;
  canvas.width = w * dpr; canvas.height = h * dpr;
  canvas.style.height = h + 'px';
  const ctx = canvas.getContext('2d'); ctx.scale(dpr, dpr);
  ctx.clearRect(0, 0, w, h);
  const all = lastQualitySamples;
  const ok = all.filter(q => q.ok && q.avgMs > 0);
  if (!all.length) {
    ctx.fillStyle = '#b8ad97'; ctx.font = '15px system-ui';
    ctx.fillText('Collecting gateway samples…', 14, 30);
    $('qualityNote').textContent = '';
    return;
  }
  const max = Math.max(10, ...ok.map(q => q.avgMs)) * 1.15;
  const totalSamples = all.reduce((a, q) => a + (q.count || 1), 0);
  const totalFailures = all.reduce((a, q) => a + (q.failures != null ? q.failures : (q.ok ? 0 : 1)), 0);
  const padX = 10, padTop = 10, padBottom = 14;
  const x = i => padX + i / Math.max(1, all.length - 1) * Math.max(0, w - padX * 2);
  ctx.strokeStyle = '#e8b33c'; ctx.lineWidth = 2; ctx.beginPath();
  let pen = false, gaps = 0;
  all.forEach((q, i) => {
    if (!(q.ok && q.avgMs > 0)) { pen = false; return; }
    if (i && q.at - all[i - 1].at > 150000 * Math.max(1, q.count || 1)) { pen = false; gaps++; }
    const y = h - padBottom - Math.min(1, q.avgMs / max) * (h - padTop - padBottom);
    pen ? ctx.lineTo(x(i), y) : ctx.moveTo(x(i), y); pen = true;
  });
  ctx.stroke();
  ctx.fillStyle = '#e8b33c';
  all.forEach((q, i) => { // a lone/second sample must stay visible, not blank the chart
    if (!(q.ok && q.avgMs > 0)) return;
    const y = h - padBottom - Math.min(1, q.avgMs / max) * (h - padTop - padBottom);
    ctx.beginPath(); ctx.arc(x(i), y, 2.5, 0, Math.PI * 2); ctx.fill();
  });
  ctx.strokeStyle = '#e5484d'; ctx.lineWidth = 2;
  all.forEach((q, i) => {
    if (!(q.failures != null ? q.failures > 0 : !(q.ok && q.avgMs > 0))) return;
    const cx = Math.min(w - 6, Math.max(6, x(i))), cy = h - 8;
    ctx.beginPath(); ctx.moveTo(cx - 4, cy - 4); ctx.lineTo(cx + 4, cy + 4);
    ctx.moveTo(cx + 4, cy - 4); ctx.lineTo(cx - 4, cy + 4); ctx.stroke();
  });
  $('qualityNote').textContent = `peak scale ${max.toFixed(0)} ms · whole history: ${totalSamples} sample(s) ` +
    `in ${all.length} chart point(s) · ${totalFailures} failed (red ×)${gaps ? ` · ${gaps} time gap(s)` : ''}`;
}
let wolRunning = false, qualityRunning = false;
async function doWake(mac) {
  if (wolRunning) return;
  wolRunning = true;
  $('wolMsg').textContent = 'Sending wake packet…';
  try {
    const r = await api.wakeOnLan(mac);
    $('wolMsg').textContent = r.ok ? r.note : (r.error || 'Wake failed.');
  } catch (e) { $('wolMsg').textContent = 'Wake failed: ' + (e && e.message || e); }
  finally { wolRunning = false; }
}

function drawChart() {
  const canvas = $('chartNet'); if (!canvas) return;
  const dpr = window.devicePixelRatio || 1;
  const w = canvas.clientWidth, h = 170;
  if (!w) return;
  canvas.width = w * dpr; canvas.height = h * dpr;
  canvas.style.height = h + 'px';
  const ctx = canvas.getContext('2d'); ctx.scale(dpr, dpr);
  ctx.clearRect(0, 0, w, h);
  if (!history.length) {
    ctx.fillStyle = '#b8ad97'; ctx.font = '15px system-ui';
    ctx.fillText('Collecting samples…', 14, 30);
    $('chartNote').textContent = '';
    return;
  }
  const max = Math.max(1024, ...history.map(p => Math.max(p.rx, p.tx))) * 1.15;
  const line = (key, color) => {
    ctx.strokeStyle = color; ctx.lineWidth = 2; ctx.beginPath();
    history.forEach((p, i) => {
      const x = 10 + i / Math.max(1, history.length - 1) * Math.max(0, w - 20);
      const y = h - 14 - Math.min(1, p[key] / max) * (h - 24);
      i ? ctx.lineTo(x, y) : ctx.moveTo(x, y);
    });
    ctx.stroke();
    ctx.fillStyle = color;
    history.forEach((p, i) => {
      const x = 10 + i / Math.max(1, history.length - 1) * Math.max(0, w - 20);
      const y = h - 14 - Math.min(1, p[key] / max) * (h - 24);
      ctx.beginPath(); ctx.arc(x, y, 2.5, 0, Math.PI * 2); ctx.fill();
    });
  };
  line('rx', '#e8b33c'); line('tx', '#ff4d55');
  $('chartNote').textContent = `peak scale ${fmtRate(max)} · ${history.length} samples`;
}

/* ---------- Sampling loop (single-flight, no stacked timers) ---------- */
async function refresh() {
  if (busy || paused) return;
  busy = true;
  try { renderSnap(await api.snapshot()); }
  catch (e) { toast('Could not read network state: ' + (e && e.message || e)); }
  finally { busy = false; }
}
function startTimer() {
  clearInterval(timer);
  timer = setInterval(refresh, settings.intervalMs);
}
$('pauseBtn').addEventListener('click', () => {
  paused = !paused;
  $('pauseBtn').textContent = paused ? 'Resume' : 'Pause';
  $('pauseBtn').setAttribute('aria-pressed', String(paused));
  $('liveDot').classList.toggle('paused', paused);
  if (!paused) refresh();
});
$('interval').addEventListener('change', async e => {
  try {
    settings = await api.settingsSet({ ...settings, intervalMs: Number(e.target.value) });
    startTimer();
  } catch (err) {
    applySettings(); // revert the selector to the value actually saved
    toast('Could not save the refresh interval: ' + (err && err.message || err));
  }
});
$('portSearch').addEventListener('input', () => { if (lastSnap) renderPorts(lastSnap); });
$('portProto').addEventListener('change', () => { if (lastSnap) renderPorts(lastSnap); });
$('refreshPorts').addEventListener('click', refresh);
$('clearHistory').addEventListener('click', () => { history = []; drawChart(); toast('History cleared.'); });
let exportBusy = false;
async function doExport(kind) {
  if (exportBusy) return;
  exportBusy = true;
  $('exportText').disabled = true; $('exportJson').disabled = true;
  try {
    const r = await api.exportReport(kind);
    if (r.ok) toast('Report saved to ' + r.filePath);
    else if (!r.canceled) toast(r.error || 'Export failed.');
  } catch (e) { toast('Export failed: ' + (e && e.message || e)); }
  finally {
    exportBusy = false;
    $('exportText').disabled = false; $('exportJson').disabled = false;
  }
}
$('exportText').addEventListener('click', () => doExport('text'));
$('exportJson').addEventListener('click', () => doExport('json'));

$('capSave').addEventListener('click', async () => {
  const iface = $('capIface').value;
  const gb = Number($('capGb').value);
  if (!iface) { $('capMsg').textContent = 'No interface is available yet.'; return; }
  if (!Number.isFinite(gb) || gb < 0 || gb > 102400) {
    $('capMsg').textContent = 'Enter a cap between 0 and 102400 GB.'; return;
  }
  $('capSave').disabled = true;
  try {
    const r = await api.usageCap(iface, Math.round(gb * 1024 ** 3));
    $('capMsg').textContent = r.ok
      ? (gb === 0 ? `Cap removed for ${iface}.` : `Cap set for ${iface}: ${gb} GB per month.`)
      : (r.error || 'Could not set the cap.');
    if (r.ok) refresh();
  } catch (e) { $('capMsg').textContent = 'Could not set the cap: ' + (e && e.message || e); }
  finally { $('capSave').disabled = false; }
});
$('wolWake').addEventListener('click', () => doWake($('wolMac').value));
$('wolSave').addEventListener('click', async () => {
  try {
    const r = await api.wolSave($('wolName').value, $('wolMac').value);
    $('wolMsg').textContent = r.ok ? `Saved ${r.device.name}.` : (r.error || 'Could not save it.');
    if (r.ok) refresh();
  } catch (e) { $('wolMsg').textContent = 'Could not save it: ' + (e && e.message || e); }
});
async function doQualitySample(manual) {
  if (qualityRunning) return;
  qualityRunning = true;
  if (manual) $('qualityMsg').textContent = 'Sampling gateway…';
  try {
    const r = await api.qualitySample();
    if (manual) $('qualityMsg').textContent = r.ok
      ? `Gateway answered in ${r.sample.avgMs} ms (jitter ${r.sample.jitterMs == null ? 'not reported' : r.sample.jitterMs + ' ms'}, loss ${r.sample.lossPercent}%).`
      : (r.error || 'Gateway sample failed.');
    if (r.usage && lastSnap) { lastSnap.usage = r.usage; renderUsageLan(lastSnap); }
    refresh();
  } catch (e) {
    if (manual) $('qualityMsg').textContent = 'Gateway sample failed: ' + (e && e.message || e);
  } finally { qualityRunning = false; }
}
$('qualityNow').addEventListener('click', () => doQualitySample(true));
$('optQuality').addEventListener('change', async e => {
  try {
    settings = await api.settingsSet({ ...settings, qualitySampling: e.target.checked });
    $('qualityMsg').textContent = settings.qualitySampling
      ? 'Gateway sampling on: three small local pings each minute.' : 'Gateway sampling off.';
    if (settings.qualitySampling) doQualitySample(false);
  } catch (err) {
    e.target.checked = settings.qualitySampling;
    $('qualityMsg').textContent = 'Could not save that setting: ' + (err && err.message || err);
  }
});
setInterval(() => {
  if (settings.qualitySampling && !paused) doQualitySample(false);
}, 60000);

window.addEventListener('resize', () => { if (currentView === 'overview') drawChart(); if (currentView === 'usage') drawQualityChart(); });

/* ---------- Tools ---------- */
let jobSeq = 0;
const newJobId = () => `job-${Date.now()}-${++jobSeq}`;
function toolError(el, msg) { el.innerHTML = `<p class="error">${esc(msg)}</p>`; }
let pingJob = null, traceJob = null, dnsRunning = false;
$('pingBtn').addEventListener('click', async () => {
  const host = $('pingHost').value, count = Number($('pingCount').value);
  const out = $('pingResult');
  pingJob = newJobId();
  $('pingBtn').disabled = true; $('pingCancel').hidden = false;
  out.innerHTML = '<p class="muted">Pinging…</p>';
  try {
    const r = await api.ping(host, count, pingJob);
    if (!r.ok) {
      out.innerHTML = `<p class="error">${esc(r.error || 'Ping failed.')}</p>` +
        (r.raw ? `<pre>${esc(r.raw)}</pre>` : '');
    } else {
      out.innerHTML = `<p class="ok">${esc(r.host)}: ${r.received}/${r.transmitted} replies, ` +
        `${r.lossPercent}% loss${r.avgMs != null ? `, average ${r.avgMs} ms (min ${r.minMs}, max ${r.maxMs})` : ''}</p>` +
        (r.raw ? `<pre>${esc(r.raw)}</pre>` : '');
    }
  } catch (e) { toolError(out, String(e && e.message || e)); }
  finally { $('pingBtn').disabled = false; $('pingCancel').hidden = true; pingJob = null; }
});
$('pingCancel').addEventListener('click', () => { if (pingJob) api.cancel(pingJob); });
$('dnsBtn').addEventListener('click', async () => {
  const out = $('dnsResult');
  dnsRunning = true;
  $('dnsBtn').disabled = true;
  out.innerHTML = '<p class="muted">Looking up…</p>';
  try {
    const r = await api.dns($('dnsHost').value, $('dnsType').value);
    if (!r.ok) toolError(out, r.error || 'DNS lookup failed.');
    else out.innerHTML = `<p class="ok">${esc(r.type)} records for ${esc(r.host)}:</p>` +
      (r.records.length
        ? `<pre>${esc(r.records.join('\n'))}</pre>`
        : '<p class="muted">No records returned.</p>');
  } catch (e) { toolError(out, String(e && e.message || e)); }
  finally { $('dnsBtn').disabled = false; dnsRunning = false; }
});
$('traceBtn').addEventListener('click', async () => {
  const out = $('traceResult');
  traceJob = newJobId();
  $('traceBtn').disabled = true; $('traceCancel').hidden = false;
  out.innerHTML = '<p class="muted">Tracing route… this can take up to a minute.</p>';
  try {
    const r = await api.traceroute($('traceHost').value, traceJob);
    const hops = (r.hops || []).map(hp =>
      `<div class="list-row"><span>Hop ${hp.hop}</span>` +
      `<span class="addr grow">${esc(hp.host || '* * *')}</span>` +
      `<span>${hp.timesMs.length ? hp.timesMs.map(t => t + ' ms').join(' · ') : 'no reply'}</span></div>`).join('');
    out.innerHTML = (r.ok
      ? `<p class="ok">Route to ${esc(r.host)} (${esc(r.tool)}):</p>`
      : `<p class="error">${esc(r.error || 'Traceroute failed.')}</p>`) + hops +
      (r.raw && !hops ? `<pre>${esc(r.raw)}</pre>` : '');
  } catch (e) { toolError(out, String(e && e.message || e)); }
  finally { $('traceBtn').disabled = false; $('traceCancel').hidden = true; traceJob = null; }
});
$('traceCancel').addEventListener('click', () => { if (traceJob) api.cancel(traceJob); });
for (const [input, btn] of [['pingHost', 'pingBtn'], ['dnsHost', 'dnsBtn'], ['traceHost', 'traceBtn']]) {
  $(input).addEventListener('keydown', e => { if (e.key === 'Enter') $(btn).click(); });
}

/* ---------- Guide, settings, init ---------- */
$('guideBody').innerHTML = (window.NETWORKFORGE_GUIDE || []).map(([title, body]) =>
  `<div class="guide-item"><h3>${esc(title)}</h3><p>${esc(body)}</p></div>`).join('');
function applySettings() {
  $('interval').value = String(settings.intervalMs);
  $('optMotion').checked = settings.reducedMotion;
  $('optLoopback').checked = settings.showLoopback;
  $('optQuality').checked = !!settings.qualitySampling;
  document.body.classList.toggle('reduced-motion', settings.reducedMotion);
}
$('saveSettings').addEventListener('click', async () => {
  $('saveSettings').disabled = true;
  try {
    settings = await api.settingsSet({ ...settings,
      reducedMotion: $('optMotion').checked, showLoopback: $('optLoopback').checked });
    applySettings(); startTimer();
    if (lastSnap) renderSnap(lastSnap, { record: false });
    $('settingsMsg').textContent = 'Settings saved.';
  } catch (e) {
    applySettings(); // revert checkboxes to the values actually saved
    $('settingsMsg').textContent = 'Could not save settings: ' + (e && e.message || e);
  } finally { $('saveSettings').disabled = false; }
});
(async () => {
  try { settings = await api.settingsGet(); } catch {}
  applySettings();
  document.querySelector('[data-view="overview"]').classList.add('active');
  await refresh();
  startTimer();
})();

/* ---------- Back law (2026-12-17) ----------
   Internal Back/navigation is immediate unless unsaved changes or a running
   operation would be lost; then a clear Keep/Discard (or Stay/Cancel)
   choice is shown. The renderer also reports dirty/running state to the
   main process, which asks Stay / Exit before the window closes. */
function backLawConfirm({ title, body, keepLabel = 'Keep editing', discardLabel = 'Discard' }) {
  return new Promise(resolve => {
    const overlay = document.createElement('div');
    overlay.setAttribute('role', 'alertdialog');
    overlay.setAttribute('aria-modal', 'true');
    overlay.setAttribute('aria-label', title);
    overlay.style.cssText = 'position:fixed;inset:0;z-index:9999;display:flex;' +
      'align-items:center;justify-content:center;padding:18px;box-sizing:border-box;' +
      'background:rgba(0,0,0,.72)';
    const card = document.createElement('div');
    card.style.cssText = 'box-sizing:border-box;width:min(440px,92vw);max-height:88vh;overflow:auto;' +
      'background:linear-gradient(160deg,#1c1a17,#0a0a0c 55%);color:#f5efe2;' +
      'border:1px solid #e8b33c;border-radius:16px;padding:22px;' +
      'box-shadow:0 18px 50px rgba(0,0,0,.65),inset 0 1px 0 rgba(255,255,255,.14);' +
      'font:15px/1.5 system-ui,sans-serif';
    const h = document.createElement('h2');
    h.textContent = title;
    h.style.cssText = 'margin:0 0 10px;font-size:19px;color:#ffd977;overflow-wrap:anywhere';
    const p = document.createElement('p');
    p.textContent = body;
    p.style.cssText = 'margin:0 0 18px;color:#e8e0cd;overflow-wrap:anywhere';
    const row = document.createElement('div');
    row.style.cssText = 'display:flex;gap:10px;justify-content:flex-end;flex-wrap:wrap';
    const keep = document.createElement('button');
    keep.type = 'button'; keep.textContent = keepLabel;
    keep.style.cssText = 'min-height:44px;padding:10px 18px;border-radius:10px;cursor:pointer;' +
      'background:transparent;color:#ffd977;border:1px solid #e8b33c;font:inherit;font-weight:600';
    const discard = document.createElement('button');
    discard.type = 'button'; discard.textContent = discardLabel;
    discard.style.cssText = 'min-height:44px;padding:10px 18px;border-radius:10px;cursor:pointer;' +
      'background:linear-gradient(160deg,#ff4d55,#b3001b);color:#fff;border:1px solid #ff8a90;' +
      'font:inherit;font-weight:700;box-shadow:inset 0 1px 0 rgba(255,255,255,.35)';
    const done = value => {
      document.removeEventListener('keydown', onKey, true);
      overlay.remove();
      resolve(value);
    };
    const onKey = e => {
      if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); done(false); }
    };
    document.addEventListener('keydown', onKey, true);
    keep.addEventListener('click', () => done(false));
    discard.addEventListener('click', () => done(true));
    overlay.addEventListener('click', e => { if (e.target === overlay) done(false); });
    row.append(keep, discard);
    card.append(h, p, row);
    overlay.appendChild(card);
    document.body.appendChild(overlay);
    keep.focus();
  });
}
let __backLawLastState = '';
function backLawReport(bridge, dirty, running, detail) {
  const state = { dirty: !!dirty, running: !!running, detail: detail || '' };
  const key = JSON.stringify(state);
  if (key === __backLawLastState) return;
  __backLawLastState = key;
  try {
    if (bridge && typeof bridge.reportExitState === 'function') bridge.reportExitState(state);
  } catch { /* main process also tracks running work itself */ }
}
function backLawWatch(bridge, check) {
  const tick = () => {
    try {
      const r = check() || {};
      backLawReport(bridge, r.dirty, r.running, r.detail);
    } catch { /* a transient DOM state must never break the app */ }
  };
  tick();
  setInterval(tick, 600);
}

backLawWatch(window.networkForge, () => {
  const dirty = ($('optMotion') && $('optMotion').checked !== settings.reducedMotion) ||
    ($('optLoopback') && $('optLoopback').checked !== settings.showLoopback) ||
    ($('wolMac') && $('wolMac').value.trim() !== '') ||
    ($('wolName') && $('wolName').value.trim() !== '');
  const running = !!(pingJob || traceJob || dnsRunning || wolRunning || qualityRunning);
  return {
    dirty: !!dirty,
    running,
    detail: running ? 'A network tool (ping, DNS, or traceroute) is still running.'
      : dirty ? 'Network settings have unsaved changes.' : '',
  };
});
