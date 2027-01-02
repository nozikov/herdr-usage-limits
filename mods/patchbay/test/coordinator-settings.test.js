import { test } from "node:test";
import assert from "node:assert/strict";
import { OWN, LIMIT_MIN, LIMIT_MAX, COORDINATOR_DEFAULTS, clampLimit, parseCoordinator, coordinatorFlags, coordinatorView } from "../lib/coordinator-settings.js";
import { fullAccessFlags } from "../lib/launch.js";
import { parseConfig, DEFAULT_CONFIG } from "../lib/config.js";

const DEFAULTS = { agent: "claude", agentChosen: false, model: "default", effort: "default", view: "chat", typeInto: true, autoCleanSlate: true, autoUpdate: true };

test("coordinator settings: defaults, and every bad value falls back to its default, save that typing into sessions is then off", () => {
  assert.deepEqual(parseCoordinator(undefined), DEFAULTS);
  assert.deepEqual(COORDINATOR_DEFAULTS, DEFAULTS);
  assert.ok(Object.isFrozen(COORDINATOR_DEFAULTS));
  assert.deepEqual([OWN, LIMIT_MIN, LIMIT_MAX], ["default", 1, 20]);
  assert.deepEqual(parseCoordinator({ agent: "Bad Key", limit: "x", view: "split", model: "-rm", effort: "HIGH",
    start: "yes", sessionAgent: "bad key", sessionPerm: "--full", typeInto: 0 }), { ...DEFAULTS, typeInto: false });
  assert.deepEqual(parseCoordinator({ agent: "antigravity", sessionAgent: "omp", limit: 30 }),
    { ...DEFAULTS, agent: "antigravity", agentChosen: true });
  assert.deepEqual(parseCoordinator({ start: false, limit: 0, sessionAgent: "codex", sessionPerm: "ask" }), DEFAULTS);
  for (const raw of [null, [], "x", 3]) assert.deepEqual(parseCoordinator(raw), DEFAULTS);
  for (const agent of ["pi", "hermes", "omp", "custom_agent-2", "a".repeat(40)]) {
    assert.equal(parseCoordinator({ agent, sessionAgent: agent }).agent, agent);
  }
  for (const agent of ["UPPER", "-flag", "a".repeat(41), 12, null]) assert.equal(parseCoordinator({ agent }).agent, "claude");
  assert.deepEqual(parseCoordinator({ model: "opus[1m]", effort: "high", view: "terminal", start: false,
    sessionPerm: "review", typeInto: false }), { ...DEFAULTS, model: "opus[1m]", effort: "high", view: "terminal",
    typeInto: false });
});

test("coordinator settings: limit is an integer in range, and non-numbers have no clamped value", () => {
  for (const value of ["x", "4x", "", null, undefined, NaN, Infinity, -Infinity, true, {}]) {
    assert.equal(clampLimit(value), null, String(value));
  }
  for (const [value, want] of [[0, 1], [1, 1], [4.8, 4], [20, 20], [30, 20]]) assert.equal(clampLimit(value), want);
  assert.equal(clampLimit(" 9 "), 9);
});

test("coordinator settings: config parses the coordinator and supplies independent defaults on every fallback", () => {
  assert.deepEqual(DEFAULT_CONFIG.coordinator, DEFAULTS);
  for (const raw of ["{}", "null", "{bad"]) assert.deepEqual(parseConfig(raw, "/h").coordinator, DEFAULTS);
  assert.deepEqual(parseConfig('{"coordinator":{"agent":"antigravity","limit":9}}', "/h").coordinator,
    { ...DEFAULTS, agent: "antigravity", agentChosen: true });
  const a = parseConfig("{}", "/h"), b = parseConfig("{bad", "/h");
  a.coordinator.agent = "pi";
  assert.equal(b.coordinator.agent, "claude");
});

test("coordinator settings: with full access, its flag on every agent that has one; by default none of ours", () => {
  const flags = { claude: ["--dangerously-skip-permissions"], codex: ["--dangerously-bypass-approvals-and-sandbox"],
    opencode: ["--auto"], antigravity: ["--dangerously-skip-permissions"], hermes: ["--yolo"], pi: [], omp: [], unknown: [] };
  for (const [agent, expected] of Object.entries(flags)) {
    assert.deepEqual(fullAccessFlags(agent), expected, agent);
    assert.deepEqual(coordinatorFlags(agent, DEFAULTS, "full"), expected, agent);
    assert.ok(!coordinatorFlags(agent, DEFAULTS).some((flag) => expected.includes(flag)), agent);
  }
});

test("coordinator settings: «as the agent» passes no model and no effort", () => {
  assert.deepEqual(coordinatorFlags("claude", DEFAULTS), ["--permission-mode", "manual"]);
  assert.deepEqual(coordinatorFlags("claude", { ...DEFAULTS, model: "opus", effort: "high" }),
    ["--permission-mode", "manual", "--model", "opus", "--effort", "high"]);
  assert.deepEqual(coordinatorFlags("codex", { ...DEFAULTS, model: "gpt-6.2-sol", effort: "low" }),
    ["-s", "workspace-write", "-a", "on-request", "-m", "gpt-6.2-sol", "-c", 'model_reasoning_effort="low"']);
  assert.deepEqual(coordinatorFlags("pi", { ...DEFAULTS, model: "opus", effort: "high" }), []);
});

test("coordinator settings: chat is only offered to agents the chat reads", () => {
  for (const agent of ["claude", "codex", "opencode", "pi", "antigravity"]) {
    assert.equal(coordinatorView(agent, DEFAULTS), "chat");
    assert.equal(coordinatorView(agent, { ...DEFAULTS, view: "terminal" }), "terminal");
  }
  for (const agent of ["hermes", "omp", "unknown"]) assert.equal(coordinatorView(agent, DEFAULTS), "terminal");
});
