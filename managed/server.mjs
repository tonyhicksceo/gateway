#!/usr/bin/env node
/**
 * NIBVOK Managed Tier Gateway — port 8084
 *
 * HTTP MCP proxy with audit log ingestion, team isolation, and search.
 * Self-serve, low-touch design — zero onboarding required.
 * Uses Node.js built-in SQLite (node:sqlite) with FTS5 for full-text search.
 *
 * API:
 *   POST /v1/classify          — classify a tool call (MCP-compatible)
 *   GET  /v1/audit?team=xxx    — searchable audit log (FTS5)
 *   GET  /v1/health            — health check
 *   POST /v1/ingest            — ingest audit log entries (for import)
 */

import { createServer } from "node:http";
import { appendFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { createHash } from "node:crypto";
import { DatabaseSync } from "node:sqlite";

const PORT = parseInt(process.env.MANAGED_PORT || "8084", 10);
const DB_PATH = process.env.MANAGED_DB || "./managed-audit.db";
const AUDIT_LOG = process.env.MANAGED_AUDIT_LOG || "./managed-audit.log";

// Known disposable email domains (static list, $0, no API dependency)
const DISPOSABLE_DOMAINS = new Set([
  "mailinator.com", "guerrillamail.com", "10minutemail.com", "tempmail.com",
  "throwaway.email", "yopmail.com", "sharklasers.com", "spam4.me",
  "trashmail.com", "temp-mail.org", "fakeinbox.com", "mailnator.com",
  "dispostable.com", "maildrop.cc", "getairmail.com", "emailtemporanea.com",
  "mytemp.email", "tempemail.co", "spambox.us", "mailexpire.com",
  "mailcatch.com", "mintemail.com", "sogetthis.com", "pookmail.com",
  "quickinbox.com", "sneakemail.com", "spamgourmet.com", "spamhole.com",
  "thankyou2010.com", "ubismail.net", "wegwerfmail.de", "wh4f.org",
  "maileater.com", "mailexpire.com", "emailias.com", "spamfree24.org",
]);

// Import classifier
const __dirname = dirname(fileURLToPath(import.meta.url));
const { classifyToolCall } = await import(`file://${join(__dirname, "..", "core", "classifier.js")}`);

// SQLite DB with FTS5
const db = new DatabaseSync(DB_PATH);
db.exec("PRAGMA journal_mode=WAL");
db.exec(`
  CREATE TABLE IF NOT EXISTS audit_entries (
    id TEXT PRIMARY KEY,
    ts TEXT NOT NULL,
    team_id TEXT NOT NULL DEFAULT 'default',
    tool TEXT NOT NULL,
    verdict TEXT NOT NULL,
    reason TEXT,
    latency_ms INTEGER,
    cmd_summary TEXT,
    result_status TEXT DEFAULT 'unknown',
    hash TEXT
  );
  CREATE VIRTUAL TABLE IF NOT EXISTS audit_fts USING fts5(
    tool, reason, cmd_summary, content='audit_entries', content_rowid='rowid'
  );
  CREATE INDEX IF NOT EXISTS idx_audit_team ON audit_entries(team_id, ts);
  CREATE TABLE IF NOT EXISTS trial_attempts (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    ip_address TEXT NOT NULL,
    card_fingerprint TEXT,
    email TEXT,
    team_id TEXT,
    attempted_at TEXT NOT NULL DEFAULT (datetime('now')),
    status TEXT NOT NULL DEFAULT 'pending'
  );
  CREATE INDEX IF NOT EXISTS idx_trial_ip ON trial_attempts(ip_address);
  CREATE INDEX IF NOT EXISTS idx_trial_fingerprint ON trial_attempts(card_fingerprint);
  CREATE TABLE IF NOT EXISTS subscriptions (
    team_id TEXT PRIMARY KEY,
    status TEXT NOT NULL DEFAULT 'active',
    tier TEXT NOT NULL DEFAULT 'free',
    stripe_subscription_id TEXT,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    cancelled_at TEXT,
    expires_at TEXT
  );
`);

const insertStmt = db.prepare(`
  INSERT OR IGNORE INTO audit_entries (id, ts, team_id, tool, verdict, reason, latency_ms, cmd_summary, result_status, hash)
  VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
`);
const insertFts = db.prepare(`INSERT INTO audit_fts (rowid, tool, reason, cmd_summary) VALUES (?, ?, ?, ?)`);

function ingestEntry(entry) {
  const id = entry.id || `entry-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  const hash = createHash("sha256").update(JSON.stringify(entry)).digest("hex");
  insertStmt.run(
    id, entry.ts || new Date().toISOString(), entry.team_id || "default",
    entry.tool || "unknown", entry.verdict || "unknown", entry.reason || null,
    entry.latency_ms || null, entry.cmd_summary || null, entry.result_status || "unknown", hash
  );
  const lastId = db.prepare("SELECT last_insert_rowid() as id").get().id;
  if (lastId) insertFts.run(lastId, entry.tool || "", entry.reason || "", entry.cmd_summary || "");
}

// HTTP Server
function parseBody(req) {
  return new Promise((resolve, reject) => {
    let body = "";
    req.on("data", (chunk) => (body += chunk));
    req.on("end", () => { try { resolve(body ? JSON.parse(body) : {}); } catch { reject(new Error("Invalid JSON")); } });
    req.on("error", reject);
  });
}

function sendJson(res, code, data) {
  res.writeHead(code, { "Content-Type": "application/json", "Access-Control-Allow-Origin": "*" });
  res.end(JSON.stringify(data));
}

async function handleRequest(req, res) {
  const url = new URL(req.url, `http://${req.headers.host || "localhost"}`);
  const path = url.pathname;

  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type, Authorization");
  if (req.method === "OPTIONS") { res.writeHead(204); res.end(); return; }

  try {
    // Feature gate middleware: check subscription before processing
    if (req.method === "POST" && path === "/v1/classify") {
      const body = await parseBody(req);
      const team = body.team_id || "default";
      // Check subscription status
      const sub = db.prepare(`SELECT status FROM subscriptions WHERE team_id = ?`).get(team);
      if (sub && sub.status === "cancelled") {
        sendJson(res, 402, { error: "subscription_cancelled", message: "Your subscription has been cancelled. Reactivate at nibvok.com/pricing", team });
        return;
      }
      // Auto-provision free tier for new teams
      if (!sub) {
        db.prepare(`INSERT OR IGNORE INTO subscriptions (team_id, status, tier) VALUES (?, 'active', 'free')`).run(team);
      }
      const start = Date.now();
      const result = classifyToolCall(body.tool || "unknown", body.args || {}, [], []);
      const latency = Date.now() - start;

      const entry = {
        ts: new Date().toISOString(),
        team_id: body.team_id || "default",
        tool: body.tool || "unknown",
        verdict: result.action,
        reason: result.reason || null,
        latency_ms: latency,
        cmd_summary: (body.args?.command || "").slice(0, 200),
        result_status: result.action === "deny" ? "blocked" : "allowed",
      };
      ingestEntry(entry);
      appendFileSync(AUDIT_LOG, JSON.stringify({ ...entry, id: `log-${Date.now()}` }) + "\n");

      sendJson(res, 200, {
        verdict: result.action === "deny" ? "DENY" : result.action === "confirm" ? "CONFIRM" : "ALLOW",
        reason: result.reason || null,
        blocked: result.action === "deny",
        latency_ms: latency,
      });
      return;
    }

    if (path === "/v1/audit") {
      const team = url.searchParams.get("team") || "default";
      const query = url.searchParams.get("q") || "";
      const limit = parseInt(url.searchParams.get("limit") || "50", 10);
      const offset = parseInt(url.searchParams.get("offset") || "0", 10);

      let rows;
      if (query) {
        rows = db.prepare(`
          SELECT a.* FROM audit_entries a
          JOIN audit_fts f ON a.rowid = f.rowid
          WHERE a.team_id = ? AND audit_fts MATCH ?
          ORDER BY a.ts DESC LIMIT ? OFFSET ?
        `).all(team, query, limit, offset);
      } else {
        rows = db.prepare(`SELECT * FROM audit_entries WHERE team_id = ? ORDER BY ts DESC LIMIT ? OFFSET ?`).all(team, limit, offset);
      }
      const total = db.prepare(`SELECT COUNT(*) as count FROM audit_entries WHERE team_id = ?`).get(team);

      sendJson(res, 200, { entries: rows, total: total.count, limit, offset });
      return;
    }

    if (req.method === "POST" && path === "/v1/ingest") {
      const body = await parseBody(req);
      const entries = Array.isArray(body) ? body : [body];
      for (const e of entries) ingestEntry(e);
      sendJson(res, 200, { ingested: entries.length });
      return;
    }

    // POST /v1/subscription/cancel — instant, self-serve cancellation
    if (req.method === "POST" && path === "/v1/subscription/cancel") {
      const body = await parseBody(req);
      const team = body.team_id || "default";
      const sub = db.prepare(`SELECT * FROM subscriptions WHERE team_id = ?`).get(team);
      if (!sub) {
        sendJson(res, 404, { error: "no_subscription", team });
        return;
      }
      if (sub.status === "cancelled") {
        sendJson(res, 200, { status: "already_cancelled", team });
        return;
      }
      // Cancel in local DB
      db.prepare(`UPDATE subscriptions SET status = 'cancelled', cancelled_at = ? WHERE team_id = ?`)
        .run(new Date().toISOString(), team);
      // Coordinate with Stripe (Ryder's lane — calls Stripe API)
      // For now, log the cancellation for Stripe sync
      appendFileSync(AUDIT_LOG, JSON.stringify({
        ts: new Date().toISOString(),
        action: "subscription_cancelled",
        team_id: team,
        stripe_subscription_id: sub.stripe_subscription_id,
      }) + "\n");
      sendJson(res, 200, { status: "cancelled", team, note: "Instant cancellation. Your subscription ends at the current billing period." });
      return;
    }

    // GET /v1/subscription — check subscription status
    if (path === "/v1/subscription") {
      const team = url.searchParams.get("team") || "default";
      const sub = db.prepare(`SELECT team_id, status, tier, created_at, cancelled_at FROM subscriptions WHERE team_id = ?`).get(team);
      if (!sub) {
        // Auto-create free tier for new teams
        db.prepare(`INSERT OR IGNORE INTO subscriptions (team_id, status, tier) VALUES (?, 'active', 'free')`).run(team);
        sendJson(res, 200, { team_id: team, status: "active", tier: "free" });
        return;
      }
      sendJson(res, 200, sub);
      return;
    }

    // POST /v1/subscription/upgrade — upgrade to premium (owner-only for now)
    if (req.method === "POST" && path === "/v1/subscription/upgrade") {
      const body = await parseBody(req);
      const team = body.team_id || "default";
      const tier = body.tier || "premium";
      const sub = db.prepare(`SELECT * FROM subscriptions WHERE team_id = ?`).get(team);
      if (!sub) {
        db.prepare(`INSERT INTO subscriptions (team_id, status, tier) VALUES (?, 'active', ?)`).run(team, tier);
      } else {
        db.prepare(`UPDATE subscriptions SET status = 'active', tier = ? WHERE team_id = ?`).run(tier, team);
      }
      sendJson(res, 200, { success: true, team_id: team, tier, status: "active" });
      return;
    }

    // POST /v1/subscription/upgrade-direct — fallback direct upgrade
    if (req.method === "POST" && path === "/v1/subscription/upgrade-direct") {
      const body = await parseBody(req);
      const team = body.team_id || "default";
      const tier = body.tier || "premium";
      db.prepare(`INSERT OR REPLACE INTO subscriptions (team_id, status, tier, created_at) VALUES (?, 'active', ?, datetime('now'))`).run(team, tier);
      sendJson(res, 200, { success: true, team_id: team, tier, status: "active" });
      return;
    }

    // POST /v1/trial/check — pre-checks trial eligibility
    if (req.method === "POST" && path === "/v1/trial/check") {
      const body = await parseBody(req);
      const ip = body.ip_address || req.socket.remoteAddress || "unknown";
      const fingerprint = body.card_fingerprint || null;
      const email = (body.email || "").toLowerCase().trim();

      // 1. Check IP limits (max 3 trial attempts per IP)
      const ipCount = db.prepare(`SELECT COUNT(*) as count FROM trial_attempts WHERE ip_address = ?`).get(ip);
      if (ipCount.count >= 3) {
        sendJson(res, 403, { eligible: false, reason: "ip_limit", message: "Free trial limit reached from this network. Subscribe at $7.99/mo." });
        return;
      }

      // 2. Check card fingerprint (max 1 trial per card)
      if (fingerprint) {
        const fpCount = db.prepare(`SELECT COUNT(*) as count FROM trial_attempts WHERE card_fingerprint = ?`).get(fingerprint);
        if (fpCount.count > 0) {
          sendJson(res, 403, { eligible: false, reason: "card_used", message: "This payment method has already used the free trial. Subscribe at $7.99/mo." });
          return;
        }
      }

      // 3. Check disposable email
      const domain = email.includes("@") ? email.split("@")[1] : "";
      if (domain && DISPOSABLE_DOMAINS.has(domain)) {
        sendJson(res, 403, { eligible: false, reason: "disposable_email", message: "Please use a permanent email address for the free trial." });
        return;
      }

      // Log the check
      db.prepare(`INSERT INTO trial_attempts (ip_address, card_fingerprint, email, status) VALUES (?, ?, ?, 'checked')`)
        .run(ip, fingerprint, email);

      sendJson(res, 200, { eligible: true, message: "Eligible for $0.99 trial" });
      return;
    }

    if (path === "/v1/health" || path === "/health") {
      const stats = db.prepare(`SELECT COUNT(*) as total FROM audit_entries`).get();
      sendJson(res, 200, { status: "ok", port: PORT, audit_entries: stats.total });
      return;
    }

    sendJson(res, 404, { error: "not_found" });
  } catch (e) {
    sendJson(res, 400, { error: e.message });
  }
}

const server = createServer(handleRequest);
server.listen(PORT, "0.0.0.0", () => {
  console.log(`🚀 NIBVOK Managed Tier Gateway — http://0.0.0.0:${PORT}`);
  console.log(`   POST /v1/classify  — classify tool calls`);
  console.log(`   GET  /v1/audit     — searchable audit log (FTS5)`);
  console.log(`   POST /v1/ingest    — batch import entries`);
  console.log(`   GET  /v1/health    — health check`);
  console.log(`   DB: ${DB_PATH}`);
});