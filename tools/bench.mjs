// NetworkForge Rust vs JavaScript socket-table parsing benchmark by A.R.J.
// Workload: parsing a /proc/net/tcp-format table (the largest socket table
// NetworkForge reads) into row/listening/established counts and a port
// checksum. Identical input, identical output required.
// Build first:  cargo build --release --manifest-path rust/Cargo.toml
// Run:          node tools/bench.mjs
import fs from 'node:fs';
import { spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
const core = createRequire(import.meta.url)('../core.js');
const BIN = new URL('../rust/target/release/networkforge-procnet', import.meta.url).pathname;
if (!fs.existsSync(BIN)) {
  console.error('Rust helper not built. Run: cargo build --release --manifest-path rust/Cargo.toml');
  process.exit(2);
}
function jsParse(text) {
  const rows = core.parseProcNet(text, 'tcp', false);
  return { rows: rows.length,
    listening: rows.filter(core.isListening).length,
    established: rows.filter(r => r.state === 'ESTABLISHED').length,
    portChecksum: rows.reduce((a, r) => a + r.localPort, 0) };
}
function rustParse(text) {
  const r = spawnSync(BIN, [], { input: text, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  return JSON.parse(r.stdout.trim());
}
function synthetic(n) {
  const states = ['0A', '01', '06', '08'];
  const lines = ['  sl  local_address rem_address   st tx_queue rx_queue tr tm->when retrnsmt   uid  timeout inode'];
  for (let i = 0; i < n; i++) {
    const port = (1024 + (i * 37) % 60000).toString(16).toUpperCase().padStart(4, '0');
    const addr = ((i * 2654435761) >>> 0).toString(16).toUpperCase().padStart(8, '0');
    lines.push(`  ${i}: ${addr}:${port} 0100007F:01BB ${states[i % 4]} 00000000:00000000 00:00000000 00000000  1000        0 ${100000 + i} 1 0000000000000000 100 0 0 10 0`);
  }
  return lines.join('\n') + '\n';
}
function bench(label, text, runs) {
  const jsOut = jsParse(text), rustOut = rustParse(text);
  const identical = JSON.stringify(jsOut) === JSON.stringify(rustOut);
  let t = performance.now();
  for (let i = 0; i < runs; i++) jsParse(text);
  const jsMs = (performance.now() - t) / runs;
  t = performance.now();
  for (let i = 0; i < runs; i++) rustParse(text);
  const rustMs = (performance.now() - t) / runs;
  const result = { label, lines: text.split('\n').length - 1, runs, identical,
    jsMsPerParse: +jsMs.toFixed(3), rustMsPerParseInclSpawn: +rustMs.toFixed(3),
    speedupInclSpawn: +(jsMs / rustMs).toFixed(2), output: jsOut };
  console.log(JSON.stringify(result, null, 2));
  return result;
}
// Real-size workload: this machine's actual table, plus a realistic busy
// desktop size (500 sockets) and a large synthetic table (100,000 sockets).
let real = '';
try { real = fs.readFileSync('/proc/net/tcp', 'utf8'); } catch {}
const results = [];
if (real) results.push(bench('real /proc/net/tcp (this machine)', real, 200));
results.push(bench('synthetic busy desktop (500 sockets)', synthetic(500), 200));
results.push(bench('synthetic large (100000 sockets)', synthetic(100000), 20));
if (results.some(r => !r.identical)) { console.error('OUTPUT MISMATCH'); process.exit(1); }
console.log('All outputs identical between JavaScript and Rust.');
