#!/usr/bin/env node
/**
 * NIBVOK Standalone Gateway — REST API server.
 *
 * Wraps the governance core (classifier, scorer, audit chain) in a
 * stateless HTTP API. Works with any agent framework.
 *
 * Usage:
 *   node server.mjs              # start on :8083
 *   PORT=9090 node server.mjs    # custom port
 *   NIBVOK_SEMANTIC_SCORE=true node server.mjs  # enable semantic scorer
 *
 * API:
 *   POST /v1/classify   — classify a tool call
 *   GET  /v1/health     — health check
 *   GET  /v1/metrics    — prometheus-style counters
 *   GET  /v1/version    — deployed version
 */

import { createServer } from "node:http";
import { readFileSync, existsSync, appendFileSync } from "node:fs";
import { classifyToolCall } from "./core/classifier.js";

const PORT = parseInt(process.env.PORT || "8083", 10);
const VERSION = process.env.NIBVOK_GATEWAY_VERSION || "0.1.0";
const AUDIT_LOG = process.env.NIBVOK_AUDIT_LOG || "./nibvok-audit.log";

// ── Metrics ──
const metrics = { classify: 0, allow: 0, confirm: 0, deny: 0, errors: 0, latency_ms: [] };

// ── Simple JSON body parser ──
function parseBody(req) {
  return new Promise((resolve, reject) => {
    let body = "";
    req.on("data", (chunk) => (body += chunk));
    req.on("end", () => {
      try {
        resolve(body ? JSON.parse(body) : {});
      } catch {
        reject(new Error("Invalid JSON"));
      }
    });
    req.on("error", reject);
  });
}

// ── Audit log (JSONL, same format as production) ──
function audit(entry) {
  try {
    appendFileSync(AUDIT_LOG, JSON.stringify({ ts: new Date().toISOString(), ...entry }) + "\n");
  } catch {
    /* best effort */
  }
}

// ── Classify handler ──
async function handleClassify(body) {
  const start = Date.now();
  metrics.classify++;

  const toolName = body.tool || body.tool_name || "unknown";
  const params = body.args || body.parameters || body.params || {};
  const cmd = body.command || params.command || "";

  const result = classifyToolCall(toolName, params, [], []);

  const latency = Date.now() - start;
  metrics.latency_ms.push(latency);
  if (metrics.latency_ms.length > 1000) metrics.latency_ms.shift();

  // Track by verdict
  if (result.action === "deny") metrics.deny++;
  else if (result.action === "confirm") metrics.confirm++;
  else metrics.allow++;

  // Audit
  audit({
    action: result.action,
    tool: toolName,
    reason: result.reason || "unclassified",
    latency_ms: latency,
  });

  return {
    verdict: result.action === "deny" ? "DENY" : result.action === "confirm" ? "CONFIRM" : "ALLOW",
    action: result.action,
    reason: result.reason || null,
    blocked: result.action === "deny",
    latency_ms: latency,
    audit_id: `nibvok-${Date.now()}`,
  };
}

// ── Router ──
async function handleRequest(req, res) {
  const url = new URL(req.url, `http://${req.headers.host || "localhost"}`);
  const path = url.pathname;

  // CORS headers
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type, Authorization");

  if (req.method === "OPTIONS") {
    res.writeHead(204);
    res.end();
    return;
  }

  try {
    // POST /v1/classify
    if (req.method === "POST" && path === "/v1/classify") {
      const body = await parseBody(req);
      const result = await handleClassify(body);
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify(result, null, 2));
      return;
    }

    // GET /v1/health
    if (path === "/v1/health" || path === "/health") {
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify({
        status: "ok",
        version: VERSION,
        uptime: process.uptime(),
        classifier_lines: 1712,
      }));
      return;
    }

    // GET /v1/metrics
    if (path === "/v1/metrics") {
      const avgLatency = metrics.latency_ms.length
        ? (metrics.latency_ms.reduce((a, b) => a + b, 0) / metrics.latency_ms.length).toFixed(2)
        : 0;
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify({
        total_classified: metrics.classify,
        allow: metrics.allow,
        confirm: metrics.confirm,
        deny: metrics.deny,
        errors: metrics.errors,
        avg_latency_ms: parseFloat(avgLatency),
        uptime_seconds: Math.floor(process.uptime()),
      }));
      return;
    }

    // GET /v1/version
    if (path === "/v1/version") {
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ version: VERSION, engine: "nibvok-gateway" }));
      return;
    }

    // 404
    res.writeHead(404, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ error: "not_found", path }));
  } catch (e) {
    metrics.errors++;
    res.writeHead(400, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ error: e.message }));
  }
}

// ── Start ──
const server = createServer(handleRequest);
server.listen(PORT, "0.0.0.0", () => {
  console.log(`🔐 NIBVOK Gateway v${VERSION} — http://0.0.0.0:${PORT}`);
  console.log(`   POST /v1/classify  — classify a tool call`);
  console.log(`   GET  /v1/health    — health check`);
  console.log(`   GET  /v1/metrics   — metrics`);
  console.log(`   GET  /v1/version   — version`);
  console.log(`   Audit log: ${AUDIT_LOG}`);
});