/**
 * NIBVOK Gateway — stdin/stdout subprocess protocol
 * Receives JSON lines on stdin, writes verdict JSON to stdout.
 * Core engine extracted from production nibvok-ai-security plugin.
 */
const POL_PATH = './policy.json';
const AUD_PATH = './audit.jsonl';
import { existsSync, readFileSync, appendFileSync } from 'fs';
import { createInterface } from 'readline';
import { createClassifier } from './classifier.js';
import { entryHash, chainPayload, verifyChain } from './audit-chain.js';
import { createScorer } from './semantic-scorer.mjs';
import { loadPolicies } from './policies.js';

let cls, scr, pol, log = [], t0 = Date.now();

function init() {
  pol = loadPolicies(existsSync(POL_PATH) ? JSON.parse(readFileSync(POL_PATH, 'utf-8')) : { rules: [], ollama: {} });
  cls = createClassifier({ policies: pol });
  scr = createScorer({ ollamaEndpoint: pol.ollama ? pol.ollama.endpoint : null });
  loadAudit();
}

let lastHash = null;

function loadAudit() {
  if (existsSync(AUD_PATH)) {
    const text = readFileSync(AUD_PATH, 'utf-8');
    if (text.trim()) {
      const lines = text.trim().split('\n');
      for (const line of lines) {
        try { const e = JSON.parse(line); log.push(e); } catch(e) {}
      }
      if (log.length > 0) lastHash = log[log.length - 1].hash;
    }
  }
}

function saveAudit(entry) {
  try { appendFileSync(AUD_PATH, JSON.stringify(entry) + '\n', 'utf-8'); } catch(e) {}
}

function cl(tool, args, role, ctx) {
  let r = cls.classify(tool, args, { role, context: ctx });
  let v = r.verdict, s = r.score, reas = [r.reason];
  if (scr && pol.ollama && !pol.ollama.disabled) {
    let sem = scr.score(tool, args, ctx);
    if (sem) {
      if (sem.score > 80 && v === 'ALLOW') { v = 'CONFIRM'; s = sem.score; reas.push('Sem: ' + sem.reason); }
      if (sem.score < 20 && v === 'ALLOW') { v = 'DENY'; s = sem.score; reas.push('Sem: ' + sem.reason); }
    }
  }
  let record = { ts: new Date().toISOString(), tool, args, role, verdict: v, score: s, reason: reas.join('; ') };
  let hash = entryHash(chainPayload(record), lastHash);
  record.hash = hash;
  log.push(record);
  saveAudit(record);
  lastHash = hash;
  return { verdict: v, score: s, reason: reas.join('; '), audit_id: hash };
}

function h(req) {
  switch (req.type) {
    case 'classify': return cl(req.tool, req.args, req.agent_role, req.context);
    case 'health': return { status: 'ok', engine: 'nibvok-gateway v1.0', uptime: Math.floor((Date.now()-t0)/1000), rules: pol ? pol.rules.length : 0, ollama: scr ? !!scr.healthy : false, audits: log.length, chain_ok: log.length < 2 || verifyChain(auditText()) };
    case 'metrics': { let c={allow:0,confirm:0,deny:0}; for(let i=0;i<log.length;i++){let k=log[i].verdict.toLowerCase();if(c[k]!==undefined)c[k]++;} return {allow:c.allow,confirm:c.confirm,deny:c.deny,total:log.length}; }
    case 'audit': { let sin=req.since?new Date(req.since):null, lim=req.limit||100, e=log; if(sin) e=e.filter(x=>new Date(x.ts)>=sin); return {entries:e.slice(-lim),total:log.length}; }
    default: return { error: 'bad type' };
  }
}

function auditText() {
  return log.map(e => JSON.stringify(e)).join('\n');
}

init();
let rl = createInterface({ input: process.stdin });
rl.on('line', l => { l=l.trim(); if(!l)return; try { let rq=JSON.parse(l); let r=h(rq); r.id=rq.id||'a'; console.log(JSON.stringify(r)); } catch(e) { console.log(JSON.stringify({id:'a',error:e.message})); } });
rl.on('close', () => process.exit(0));
process.on('SIGTERM', () => process.exit(0));