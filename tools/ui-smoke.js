'use strict';
/* NetworkForge UI smoke by A.R.J: renders every view at desktop/tablet/
   phone sizes with hostile seeded data, checks horizontal overflow
   (including at large font size), navigation with Back/Close, tools,
   XSS escaping, reduced motion, and animation frame budget.
   Run: xvfb-run -a npx electron tools/ui-smoke.js */
const { app, BrowserWindow } = require('electron');
const path = require('path');
const fs = require('fs');

const sleep = ms => new Promise(r => setTimeout(r, ms));
let failures = 0, checks = 0;
function check(name, cond, detail = '') {
  checks++;
  console.log(`${cond ? 'PASS' : 'FAIL'}  ${name}${detail ? ' — ' + detail : ''}`);
  if (!cond) failures++;
}

app.whenReady().then(async () => {
  const win = new BrowserWindow({
    width: 1180, height: 840, show: true,
    webPreferences: {
      preload: path.join(__dirname, 'ui-stub-preload.js'),
      contextIsolation: true, nodeIntegration: false, sandbox: true,
    },
  });
  await win.loadFile(path.join(__dirname, '..', 'index.html'));
  await sleep(900);
  const js = code => win.webContents.executeJavaScript(code);

  check('overview renders gateway and rates',
    await js(`document.body.innerText.includes('192.168.1.1') && document.body.innerText.includes('Download')`));
  check('no script injection from hostile hostname/ssid/process',
    await js(`!document.querySelector('main script') && document.body.innerText.includes('<script>alert(1)</script>')`));
  check('chart canvas painted', await js(`document.querySelector('#chartNet').width > 0`));

  const sizes = [[1180, 840], [860, 900], [700, 900], [420, 850], [360, 740]];
  const views = ['overview', 'interfaces', 'usage', 'ports', 'wifi', 'tools', 'guide', 'settings', 'pro'];
  for (const [w, h] of sizes) {
    win.setSize(w, h);
    await sleep(220);
    for (const v of views) {
      await js(`document.querySelector('[data-view="${v}"]')?.click()`);
      await sleep(130);
      const overflow = await js(
        `Math.max(document.documentElement.scrollWidth, document.body.scrollWidth) - document.documentElement.clientWidth`);
      check(`no horizontal overflow ${v} @${w}px`, overflow <= 1, `overflow ${overflow}px`);
    }
  }
  // Large-font pass at phone width.
  win.setSize(420, 850); await sleep(220);
  await js(`document.documentElement.style.fontSize = '22px'`);
  for (const v of views) {
    await js(`document.querySelector('[data-view="${v}"]')?.click()`);
    await sleep(130);
    const overflow = await js(
      `Math.max(document.documentElement.scrollWidth, document.body.scrollWidth) - document.documentElement.clientWidth`);
    check(`no horizontal overflow ${v} @420px large font`, overflow <= 1, `overflow ${overflow}px`);
  }
  await js(`document.documentElement.style.fontSize = ''`);

  // Interfaces detail + Close.
  win.setSize(1180, 840); await sleep(250);
  await js(`document.querySelector('[data-view="interfaces"]').click()`);
  await sleep(250);
  check('interface cards render addresses and MAC',
    await js(`document.body.innerText.includes('192.168.1.42/24') && document.body.innerText.includes('aa:bb:cc:dd:ee:ff')`));
  await js(`document.querySelector('[data-iface="wlan0"]').click()`);
  await sleep(200);
  check('interface detail opens', await js(
    `!document.querySelector('#ifaceDetail').hidden && document.querySelector('#ifaceDetail').innerText.includes('Link speed')`));
  await js(`document.querySelector('#ifaceClose').click()`);
  await sleep(150);
  check('interface detail closes', await js(`document.querySelector('#ifaceDetail').hidden`));

  // Ports: search + filter + owner honesty.
  await js(`document.querySelector('[data-view="ports"]').click()`);
  await sleep(250);
  check('ports render owner and not-visible labels', await js(
    `document.body.innerText.includes('cupsd') && document.body.innerText.includes('owner not visible')`));
  await js(`const s=document.querySelector('#portSearch'); s.value='631'; s.dispatchEvent(new Event('input',{bubbles:true}))`);
  await sleep(200);
  check('port search filters', await js(
    `document.querySelectorAll('#portBody tr').length === 1 && document.body.innerText.includes('631')`));
  await js(`const s2=document.querySelector('#portSearch'); s2.value=''; s2.dispatchEvent(new Event('input',{bubbles:true}));
            const p=document.querySelector('#portProto'); p.value='udp'; p.dispatchEvent(new Event('change',{bubbles:true}))`);
  await sleep(200);
  check('protocol filter filters', await js(`document.querySelectorAll('#portBody tr').length === 1`));
  await js(`const p2=document.querySelector('#portProto'); p2.value='all'; p2.dispatchEvent(new Event('change',{bubbles:true}))`);

  // Usage & LAN view: usage table, cap alert, LAN, Wake, quality chart.
  await js(`document.querySelector('[data-view="usage"]').click()`);
  await sleep(300);
  check('usage view renders usage, cap alert and recent days', await js(
    `!document.querySelector('#view-usage').hidden &&
     document.querySelector('#usageBody').innerText.includes('wlan0') &&
     document.querySelector('#usageAlerts').innerText.includes('93%') &&
     document.querySelector('#usageRecent').innerText.includes('Recent days')`));
  check('LAN view renders devices, saved wake and Wake buttons', await js(
    `document.querySelector('#lanBody').innerText.includes('192.168.1.1') &&
     document.querySelectorAll('[data-wake]').length >= 2 &&
     document.querySelector('#wolSaved').innerText.includes('aa:bb:cc:dd:ee:ff')`));
  check('quality chart and stats render whole-history note', await js(
    `document.querySelector('#chartQuality').width > 0 &&
     document.querySelector('#qualityStats').innerText.includes('1234 sample') &&
     document.querySelector('#qualityNote').innerText.includes('whole history')`));
  await js(`document.querySelector('#qualityNow').click()`);
  await sleep(300);
  check('Sample now renders result and keeps history visible', await js(
    `document.querySelector('#qualityMsg').innerText.includes('Gateway answered') &&
     document.querySelector('#qualityNote').innerText.includes('whole history')`));

  // Wi-Fi view.
  await js(`document.querySelector('[data-view="wifi"]').click()`);
  await sleep(250);
  check('wifi renders connected network and signal', await js(
    `document.body.innerText.includes('HomeNet') && document.body.innerText.includes('82%')`));

  // Tools journeys.
  await js(`document.querySelector('[data-view="tools"]').click()`);
  await sleep(200);
  await js(`document.querySelector('#pingHost').value='example.com'; document.querySelector('#pingBtn').click()`);
  await sleep(400);
  check('ping result renders summary', await js(
    `document.querySelector('#pingResult').innerText.includes('4/4 replies')`));
  await js(`document.querySelector('#pingHost').value='example.com; id'; document.querySelector('#pingBtn').click()`);
  await sleep(400);
  check('hostile ping host rejected in UI', await js(
    `document.querySelector('#pingResult').innerText.includes('not allowed')`));
  await js(`document.querySelector('#dnsHost').value='example.com'; document.querySelector('#dnsBtn').click()`);
  await sleep(400);
  check('dns result renders', await js(
    `document.querySelector('#dnsResult').innerText.includes('93.184.216.34')`));
  await js(`document.querySelector('#traceHost').value='example.com'; document.querySelector('#traceBtn').click()`);
  await sleep(400);
  check('traceroute hops render', await js(
    `document.querySelector('#traceResult').innerText.includes('Hop 1')`));
  check('public IP omission explained', await js(
    `document.body.innerText.includes('does not look up your public IP')`));

  // Hamburger, drawer Close, Back navigation at phone size.
  win.setSize(380, 800); await sleep(280);
  await js(`document.querySelector('#hamburger').click()`);
  await sleep(300);
  check('drawer opens', await js(`!document.querySelector('#drawer').hidden`));
  await js(`document.querySelector('#drawerClose').click()`);
  await sleep(200);
  check('drawer Close button closes', await js(`document.querySelector('#drawer').hidden`));
  await js(`document.querySelector('#hamburger').click()`);
  await sleep(250);
  await js(`document.querySelector('[data-view="guide"]').click()`);
  await sleep(250);
  check('drawer closes after navigation, guide renders', await js(
    `document.querySelector('#drawer').hidden && document.body.innerText.includes('Data safety')`));
  await js(`document.querySelector('#backBtn').click()`);
  await sleep(250);
  check('Back returns to previous view', await js(
    `!document.querySelector('#view-tools').hidden`));

  // Rapid view switching + frame budget.
  win.setSize(1180, 840); await sleep(250);
  const frames = await js(`new Promise(resolve => {
    const times = []; let last = performance.now();
    function tick(now) { times.push(now - last); last = now;
      if (times.length < 60) requestAnimationFrame(tick); else resolve(times); }
    requestAnimationFrame(tick);
    const views = ['interfaces','ports','wifi','tools','guide','overview','ports','overview'];
    views.forEach((v, i) => setTimeout(() =>
      document.querySelector('[data-view="' + v + '"]')?.click(), i * 90));
  })`);
  const idle = await js(`new Promise(resolve => {
    const times = []; let last = performance.now();
    function tick(now) { times.push(now - last); last = now;
      if (times.length < 60) requestAnimationFrame(tick); else resolve(times); }
    requestAnimationFrame(tick);
  })`);
  const p95 = a => [...a].sort((x, y) => x - y)[Math.floor(a.length * 0.95)];
  console.log(`      idle frame p95 ${p95(idle).toFixed(1)}ms (headless baseline)`);
  check('rapid view-switch frames within 2.5x idle baseline',
    p95(frames) < Math.max(50, p95(idle) * 2.5),
    `p95 ${p95(frames).toFixed(1)}ms vs idle ${p95(idle).toFixed(1)}ms, max ${Math.max(...frames).toFixed(1)}ms`);

  // Pause/resume and reduced motion.
  await js(`document.querySelector('#pauseBtn').click()`);
  await sleep(150);
  check('pause toggles', await js(`document.querySelector('#pauseBtn').textContent === 'Resume'`));
  await js(`document.querySelector('#pauseBtn').click()`);
  await js(`document.querySelector('[data-view="settings"]').click()`);
  await sleep(200);
  await js(`document.querySelector('#optMotion').click(); document.querySelector('#saveSettings').click()`);
  await sleep(300);
  check('reduced-motion class applied and saved', await js(
    `document.body.classList.contains('reduced-motion') && document.querySelector('#settingsMsg').textContent.includes('saved')`));

  // Screenshot for visual inspection.
  win.setSize(1180, 840);
  await js(`document.querySelector('[data-view="overview"]').click()`);
  await sleep(1400);
  const img = await win.capturePage();
  const shot = path.join(__dirname, '..', 'ui-smoke-overview.png');
  fs.writeFileSync(shot, img.toPNG());
  console.log(`screenshot: ${shot}`);

  console.log(failures ? `\nUI smoke: ${failures}/${checks} FAILURES` : `\nUI smoke: all ${checks} checks passed`);
  app.exit(failures ? 1 : 0);
});
