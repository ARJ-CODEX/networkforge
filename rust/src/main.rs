// NetworkForge Rust assessment helper by A.R.J.
// Reads /proc/net/{tcp,tcp6,udp,udp6}-format text on stdin and prints one
// JSON line: {"rows":N,"listening":N,"established":N,"portChecksum":N}.
// Used only to measure Rust against the JavaScript parser in core.js on
// identical input with identical output. See docs/RUST_ASSESSMENT.md.
use std::io::{self, Read};

fn main() {
    let mut text = String::new();
    if io::stdin().read_to_string(&mut text).is_err() {
        println!("{{\"rows\":0,\"listening\":0,\"established\":0,\"portChecksum\":0}}");
        return;
    }
    let mut rows: u64 = 0;
    let mut listening: u64 = 0;
    let mut established: u64 = 0;
    let mut port_checksum: u64 = 0;
    for line in text.lines().skip(1) {
        let fields: Vec<&str> = line.split_whitespace().collect();
        if fields.len() < 10 {
            continue;
        }
        // fields[1] is local_address as HEXADDR:HEXPORT, fields[3] is state.
        let local = fields[1];
        let port_hex = match local.rsplit(':').next() {
            Some(p) => p,
            None => continue,
        };
        let port = match u64::from_str_radix(port_hex, 16) {
            Ok(p) if p <= 65535 => p,
            _ => continue,
        };
        if rows >= 16384 {
            break; // same safety cap as core.js parseProcNet
        }
        rows += 1;
        port_checksum = port_checksum.wrapping_add(port);
        match fields[3].to_ascii_uppercase().as_str() {
            "0A" => listening += 1,   // TCP LISTEN
            "01" => established += 1, // TCP ESTABLISHED
            _ => {}
        }
    }
    println!(
        "{{\"rows\":{},\"listening\":{},\"established\":{},\"portChecksum\":{}}}",
        rows, listening, established, port_checksum
    );
}
