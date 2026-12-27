#!/usr/bin/env node
// Turns the one-time code of a Zoho Self Client into a refresh token (docs/automation/operations.md, "The mailbox").
// Run it on your own computer: node scripts/zoho-refresh-token.mjs
// What you paste is not shown, not saved and goes only to accounts.zoho.<dc>.
import { stdin, stdout } from "node:process";

function ask(label, hidden = true) {
  stdout.write(`${label}: `);
  return new Promise((resolve) => {
    let value = "";
    if (stdin.isTTY) stdin.setRawMode(hidden);
    stdin.setEncoding("utf8");
    stdin.resume();
    const onData = (chunk) => {
      for (const ch of chunk) {
        if (ch === "\u0003") process.exit(1);
        if (ch === "\r" || ch === "\n") {
          stdin.off("data", onData);
          stdin.pause();
          if (stdin.isTTY) stdin.setRawMode(false);
          stdout.write(hidden ? "\n" : "");
          return resolve(value.trim());
        }
        value = ch === "\u007f" ? value.slice(0, -1) : value + ch;
      }
    };
    stdin.on("data", onData);
  });
}

const dc = process.argv[2] ?? "in";
if (!/^[a-z.]{2,6}$/.test(dc)) throw new Error("usage: node scripts/zoho-refresh-token.mjs [in|com|eu]");
const body = new URLSearchParams({
  grant_type: "authorization_code",
  client_id: await ask("Client ID (hidden)"),
  client_secret: await ask("Client secret (hidden)"),
  code: await ask("Code from Generate Code (hidden)"),
});
const res = await fetch(`https://accounts.zoho.${dc}/oauth/v2/token`, { method: "POST", body });
const out = await res.json().catch(() => ({}));
if (!out.refresh_token) {
  console.error(`Zoho said no (${out.error ?? `HTTP ${res.status}`}). The code works once, for the minutes you chose: make a new one and try again.`);
  process.exit(1);
}
console.log("\nPut this in Vercel as ZOHO_REFRESH_TOKEN, then clear this window:\n");
console.log(out.refresh_token);
