#!/usr/bin/env node
/**
 * Realistic mock `agy` binary for UI previewing (`AGY_BINARY=scripts/mock-agy-demo.mjs`).
 */
import { readFileSync } from "node:fs";

const raw = readFileSync(0, "utf8").trim();
const prompt = raw ? JSON.parse(raw).message.content : "Hello";

console.log(JSON.stringify({ event: "init", conversation_id: "demo-conv-1", init: { permission_mode: "request-review" } }));
console.log(
  JSON.stringify({
    event: "step_update",
    step_update: {
      step_index: 0,
      step_type: "thought",
      state: "DONE",
      text_delta: "Checking nearby features from live GPS context.",
    },
  }),
);
console.log(
  JSON.stringify({
    event: "step_update",
    step_update: {
      step_index: 1,
      step_type: "tool",
      state: "DONE",
      tool_name: "search_web",
      tool_info: { parameters: { query: prompt.slice(0, 40) }, output: "Found 3 local spots." },
    },
  }),
);
console.log(
  JSON.stringify({
    event: "step_update",
    step_update: {
      step_index: 2,
      step_type: "agent_response",
      state: "DONE",
      text_delta: [
        "You are parked right along the **Saint Lawrence River**.",
        "",
        "### Nearby Pick",
        "- **Bar Fly** — unpretentious cash-only neighborhood spot 0.4 km east.",
        '@@GOMAC {"action":"show-map-pin","lat":45.5017,"lon":-73.5673,"label":"Saint Lawrence Overlook","note":"Quiet riverside pullout"}',
        '@@GOMAC {"action":"show-place-card","name":"Bar Fly","category":"Dive Bar","summary":"Cash-only, pool table, local regulars.","url":"https://example.com"}',
      ].join("\n"),
      usage: { input_tokens: 420, cache_read_tokens: 120, output_tokens: 85 },
    },
  }),
);
console.log(
  JSON.stringify({
    event: "result",
    result: { status: "SUCCESS", conversation_id: "demo-conv-1" },
  }),
);
