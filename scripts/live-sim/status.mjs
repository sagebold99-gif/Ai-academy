#!/usr/bin/env node
// Prints "run" or "done" for the live-sim workflow, so finished simulations skip the browser install.
// Usage: node status.mjs <results dir>
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { SIM_DAYS, simDay } from "./lib.mjs";

let state = {};
try { state = JSON.parse(readFileSync(join(process.argv[2] ?? "sim-results", "state.json"), "utf8")); } catch { /* first run */ }
// Days count only from the first run that signed someone in (sim.mjs), so a missing key never ends the test.
const done = state.finished || (state.signedIn && state.startDay && simDay(state.startDay) > SIM_DAYS);
console.log(done ? "done" : "run");
