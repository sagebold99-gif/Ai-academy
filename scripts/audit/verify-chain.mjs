#!/usr/bin/env node
// Checks the audit log's hash chain (migration 20270101100000_security_hardening.sql) and prints the newest hash.
//
//   SUPABASE_URL=https://<project>.supabase.co SUPABASE_SECRET_KEY=... node scripts/audit/verify-chain.mjs [anchors.txt]
//
// With a file argument it also checks every hash saved there earlier (one "seq hash" pair per line) and adds
// today's newest one. Keep that file outside Supabase (for example in a private Drive folder): if someone with the
// database password rewrote the whole chain, the saved hashes would no longer match. Exit code 1 on any problem.
import { appendFileSync, readFileSync } from "node:fs";

const base = (process.env.SUPABASE_URL ?? "").replace(/\/+$/, "");
const key = process.env.SUPABASE_SECRET_KEY ?? "";
if (!/^https:\/\//.test(base) || key.length < 20) {
  console.error("Set SUPABASE_URL (https://...) and SUPABASE_SECRET_KEY.");
  process.exit(2);
}
const headers = { apikey: key, "content-type": "application/json", ...(key.startsWith("eyJ") ? { authorization: `Bearer ${key}` } : {}) };

const res = await fetch(`${base}/rest/v1/rpc/verify_audit_chain`, { method: "POST", headers, body: "{}" });
if (!res.ok) {
  console.error(`verify_audit_chain failed: HTTP ${res.status} ${await res.text()}`);
  process.exit(1);
}
const [check] = await res.json();
if (!check?.ok) {
  console.error(`BROKEN: the chain fails at entry ${check?.first_bad_seq} (${check?.rows_checked} read).`);
  process.exit(1);
}
console.log(`OK: ${check.rows_checked} entries, newest #${check.head_seq} ${check.head_hash}`);

const file = process.argv[2];
if (file) {
  let bad = 0;
  let saved = "";
  try {
    saved = readFileSync(file, "utf8");
  } catch (e) {
    if (e?.code !== "ENOENT") throw e; // a missing file is fine: this is the first run
  }
  for (const line of saved.split("\n")) {
    const [seq, hash] = line.trim().split(/\s+/);
    if (!seq && !hash) continue;
    // Only "<number> <64 hex>" lines are read; anything else in the file is reported, never sent anywhere.
    if (!/^\d{1,18}$/.test(seq ?? "") || !/^[0-9a-f]{64}$/.test(hash ?? "")) {
      console.error(`SKIPPED: a line in ${file} is not "<number> <hash>".`);
      bad++;
      continue;
    }
    const r = await fetch(`${base}/rest/v1/audit_log?select=row_hash&chain_seq=eq.${Number(seq)}`, { headers });
    const rows = r.ok ? await r.json() : [];
    if (rows[0]?.row_hash !== hash) {
      console.error(`MISMATCH: saved hash for entry #${seq} no longer matches.`);
      bad++;
    }
  }
  // Only a well-formed number and hash from the check are written.
  const headSeq = Number(check.head_seq);
  if (Number.isSafeInteger(headSeq) && headSeq > 0 && /^[0-9a-f]{64}$/.test(String(check.head_hash))) {
    appendFileSync(file, `${headSeq} ${check.head_hash}\n`);
  }
  if (bad) process.exit(1);
  console.log(`Saved hashes checked and today's added to ${file}.`);
}
