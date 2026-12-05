/**
 * NIBVOK Gateway — stdin/stdout subprocess protocol
 * Receives JSON lines on stdin, writes verdict JSON to stdout.
 * Core engine extracted from production nibvok-ai-security plugin.
 */
const POL_PATH = './policy.json';
const AUD_PATH = './audit.jsonl';
import { existsSync, readFileSync, appendFileSync } from 'fs';
import { createInterface } from 'readline';
import { classifyToolCall } from './classifier.js';
import { entryHash, chainPayload, verifyChain } from './audit-chain.js';
import { resolvePolicy } from './policies.js';

let pol, log = [], t0 = Date.now();
let lastHash = null;

// Simple Ollama scorer (no import wrapper needed)
let ollamaEndpoint = null;
async function scoreCall(tool, args, ctx) {
  if (!ollamaEndpoint) return null;
  try {
    const resp = await fetch(ollamaEndpoint + '/api/generate', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model: 'qwen2.5:3b',
        prompt: `Rate the risk of this AI agent action (0-100): tool=${tool} args=${JSON.stringify(args)} context=${JSON.stringify(ctx||{})}\nRespond with only a number 0-100.`,
        stream: false
      })
    });
    const data = await resp.json();
    const match = (data.response || '').match(/\d+/);
    return match ? { score: parseInt(match[0]), reason: 'ollama' } : null;
  } catch(e) { return null; }
}

function init() {
  pol = resolvePolicy(process.env);
  if (existsSync(POL_PATH)) {
    try {
      const custom = JSON.parse(readFileSync(POL_PATH, 'utf-8'));
      if (custom.ollama && custom.ollama.endpoint) ollamaEndpoint = custom.ollama.endpoint;
    } catch(e) {}
  }
  if (existsSync(AUD_PATH)) {
    try {
      const text = readFileSync(AUD_PATH, 'utf-8');
      if (text.trim()) {
        const lines = text.trim().split('\n');
        for (const line of lines) { try { log.push(JSON.parse(line)); } catch(e) {} }
        if (log.length > 0) lastHash = log[log.length - 1].hash;
      }
    } catch(e) {}
  }
}

function saveAudit(entry) {
  try { appendFileSync(AUD_PATH, JSON.stringify(entry) + '\n', 'utf-8'); } catch(e) {}
}

async function cl(tool, args, role, ctx) {
  // Run deterministic classifier
  const r = classifyToolCall(String(tool || ''), args || {}, [], []);
  let v = r.action, reas = [r.reason];
  let s = (v === 'DENY') ? 95 : (v === 'CONFIRM') ? 60 : 10;

  // Run semantic scorer if available
  if (ollamaEndpoint) {
    const sem = await scoreCall(tool, args, ctx);
    if (sem) {
      if (sem.score > 80 && v === 'ALLOW') { v = 'CONFIRM'; s = sem.score; reas.push('Sem: ' + sem.reason); }
      if (sem.score > 95 && v !== 'DENY') { v = 'DENY'; s = sem.score; reas.push('Sem override: ' + sem.reason); }
    }
  }

  // Map action to verdict string
  const vMap = { 'ALLOW': 'ALLOW', 'ALLOW_LOG': 'ALLOW', 'CONFIRM': 'CONFIRM', 'DENY': 'DENY' };
  const verdict = vMap[v] || 'DENY';

  // Create audit entry
  const record = { ts: new Date().toISOString(), tool, args, role, verdict, score: s, reason: reas.join('; ') };
  const hash = entryHash(chainPayload(record), lastHash);
  record.hash = hash;
  log.push(record);
  saveAudit(record);
  lastHash = hash;

  return { verdict, score: s, reason: reas.join('; '), audit_id: hash };
}

function auditText() {
  return log.map(e => JSON.stringify(e)).join('\n');
}

async function h(req) {
  switch (req.type) {
    case 'classify': return await cl(req.tool, req.args, req.agent_role, req.context);
    case 'health': return {
      status: 'ok', engine: 'nibvok-gateway v1.0', uptime: Math.floor((Date.now()-t0)/1000),
      rules_loaded: true, ollama: !!ollamaEndpoint,
      audits: log.length, chain_ok: log.length < 2 || verifyChain(auditText())
    };
    case 'metrics': {
      let c={allow:0,confirm:0,deny:0};
      for(let i=0;i<log.length;i++){let k=log[i].verdict.toLowerCase();if(c[k]!==undefined)c[k]++;}
      return {allow:c.allow,confirm:c.confirm,deny:c.deny,total:log.length};
    }
    case 'audit': {
      let sin=req.since?new Date(req.since):null, lim=req.limit||100, e=log;
      if(sin) e=e.filter(x=>new Date(x.ts)>=sin);
      return {entries:e.slice(-lim),total:log.length};
    }
    default: return { error: 'bad type' };
  }
}

init();
let rl = createInterface({ input: process.stdin });
rl.on('line', l => {
  l=l.trim(); if(!l)return;
  (async () => {
    try { let rq=JSON.parse(l); let r=await h(rq); r.id=rq.id||'a'; console.log(JSON.stringify(r)); }
    catch(e) { console.log(JSON.stringify({id:'a',error:e.message})); }
  })();
});
rl.on('close', () => process.exit(0));
process.on('SIGTERM', () => process.exit(0));