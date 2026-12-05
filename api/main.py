"""
NIBVOK Gateway REST API — FastAPI wrapper.
Spawns the Node.js engine as a subprocess, communicates via stdin/stdout JSON.

Endpoints:
  POST /v1/classify  ->  Tool classification (allow/confirm/deny)
  GET  /v1/health    ->  Engine health + policy status
  GET  /v1/metrics   ->  Allow/Confirm/Deny counts
  GET  /v1/audit     ->  Audit log entries
"""
import json, subprocess, os, time, logging
from pathlib import Path
from typing import Optional
from fastapi import FastAPI, HTTPException
from pydantic import BaseModel

logging.basicConfig(level=logging.INFO)
log = logging.getLogger('nibvok-gateway')

app = FastAPI(title='NIBVOK Gateway', version='1.0.0',
    description='AI Governance Gateway - classify tool calls before execution')

# Node.js engine subprocess
engine_proc = None
engine_start = 0.0

class ClassifyRequest(BaseModel):
    tool: str
    args: dict = {}
    agent_role: Optional[str] = None
    context: Optional[dict] = None

class AuditRequest(BaseModel):
    since: Optional[str] = None
    limit: int = 100

def _start_engine():
    global engine_proc, engine_start
    engine_dir = Path(__file__).parent.parent / 'core'
    engine_path = engine_dir / 'server.mjs'
    if not engine_path.exists():
        log.warning('Engine not found at %s', engine_path)
        return None
    try:
        proc = subprocess.Popen(
            ['node', str(engine_path)],
            stdin=subprocess.PIPE, stdout=subprocess.PIPE,
            stderr=subprocess.PIPE, text=True, cwd=str(engine_dir)
        )
        engine_proc = proc
        engine_start = time.time()
        log.info('Engine started (pid=%d)', proc.pid)
        return proc
    except Exception as e:
        log.error('Engine start failed: %s', e)
        return None

def _send_cmd(cmd: dict, timeout=10) -> dict:
    if not engine_proc or engine_proc.poll() is not None:
        if _start_engine() is None:
            return {'verdict': 'DENY', 'score': 0, 'reason': 'Engine unreachable (fail-closed)'}
    try:
        line = json.dumps(cmd) + chr(10)
        engine_proc.stdin.write(line)
        engine_proc.stdin.flush()
        out = engine_proc.stdout.readline()
        return json.loads(out.strip())
    except Exception as e:
        log.error('Engine comm failed: %s', e)
        return {'verdict': 'DENY', 'score': 0, 'reason': 'Engine comm error (fail-closed)'}

@app.on_event('startup')
async def startup():
    _start_engine()

@app.on_event('shutdown')
async def shutdown():
    if engine_proc:
        engine_proc.terminate()
        engine_proc.wait(timeout=5)

@app.post('/v1/classify')
async def classify(req: ClassifyRequest):
    cmd = {'type': 'classify', 'tool': req.tool, 'args': req.args}
    if req.agent_role: cmd['agent_role'] = req.agent_role
    if req.context: cmd['context'] = req.context
    result = _send_cmd(cmd)
    if 'error' in result:
        raise HTTPException(503, result['error'])
    return result

@app.get('/v1/health')
async def health():
    result = _send_cmd({'type': 'health'})
    if 'error' in result:
        raise HTTPException(503, result['error'])
    return result

@app.get('/v1/metrics')
async def metrics():
    return _send_cmd({'type': 'metrics'})

@app.get('/v1/audit')
async def audit(since: Optional[str] = None, limit: int = 100):
    cmd = {'type': 'audit', 'limit': limit}
    if since: cmd['since'] = since
    return _send_cmd(cmd)

if __name__ == '__main__':
    import uvicorn
    uvicorn.run(app, host='0.0.0.0', port=8083)
