#!/usr/bin/env node
'use strict';

/**
 * IndieAIHub MCP stdio <-> Local Streamable HTTP Bridge
 * Lets stdio-only MCP clients (e.g. Claude Code, OpenBot stdio servers) connect
 * directly to IndieAIHub's loopback MCP server (127.0.0.1) without exposing API keys.
 *
 * Usage:
 *   node mcp-stdio-bridge.cjs [--config <path>] [--url <url>] [--token <token>]
 *
 * By default reads %APPDATA%\IndieAIHub\mcp-connection.json (or INDIE_HUB_MCP_CONFIG).
 */

const fs = require('node:fs');
const path = require('node:path');
const readline = require('node:readline');

function parseArgs(argv) {
  const out = {};
  for (let i = 2; i < argv.length; i++) {
    const a = argv[i];
    if ((a === '--config' || a === '--url' || a === '--token') && argv[i + 1]) {
      out[a.slice(2)] = argv[++i];
    }
  }
  return out;
}

const cli = parseArgs(process.argv);

function loadConnection() {
  let url = cli.url || process.env.INDIE_HUB_MCP_URL || '';
  let token = cli.token || process.env.INDIE_HUB_MCP_TOKEN || '';
  if (!url || !token) {
    const cfgPath =
      cli.config ||
      process.env.INDIE_HUB_MCP_CONFIG ||
      path.join(process.env.APPDATA || '', 'IndieAIHub', 'mcp-connection.json');
    if (cfgPath && fs.existsSync(cfgPath)) {
      const cfg = JSON.parse(fs.readFileSync(cfgPath, 'utf8'));
      if (url && !token && url !== cfg.url) throw Error('自定义地址必须单独配置令牌')
      url = url || cfg.url || '';
      token = token || cfg.token || '';
    }
  }
  if (!url || !token) {
    throw new Error('未找到独立游戏 AI 中枢的 MCP 连接信息，请先在中枢内开启本机 MCP 服务');
  }
  const u=new URL(url)
  if(u.protocol!=='http:' || u.hostname!=='127.0.0.1' || u.pathname!=='/mcp' ||
    u.username || u.password || u.search || u.hash) throw Error('只允许 127.0.0.1 本机 MCP 地址')
  return { url:u.href,token };
}

let sessionId = '';
let active, closing=false
const controller=new AbortController()

function sendStdout(obj) {
  process.stdout.write(JSON.stringify(obj) + '\n');
}

async function forwardLine(line) {
  const trimmed = line.trim();
  if (!trimmed || closing) return
  let rpc;
  try {
    rpc = JSON.parse(trimmed);
  } catch {
    sendStdout({ jsonrpc: '2.0', error: { code: -32700, message: 'Invalid JSON' }, id: null });
    return;
  }

  if (!rpc || typeof rpc !== 'object' || Array.isArray(rpc) || typeof rpc.method !== 'string') {
    sendStdout({jsonrpc:'2.0',id:null,error:{code:-32600,message:'无效的 MCP 请求'}})
    return
  }
  let conn;
  try {
    if(rpc.method==='initialize') {
      await releaseSession()
      if(closing)return
    }
    conn=active || loadConnection()
  } catch (err) {
    if (rpc.id !== undefined) {
      sendStdout({jsonrpc:'2.0',id:rpc.id,error:{code:-32001,message:'请检查本机 MCP 连接配置'}})
    }
    return;
  }

  const headers = {
    'Content-Type': 'application/json',
    Authorization: `Bearer ${conn.token}`,
  };
  if (sessionId) headers['MCP-Session-Id'] = sessionId;

  try {
    const res = await fetch(conn.url, {
      method: 'POST',
      headers,
      body: JSON.stringify(rpc),
      redirect:'error',signal:AbortSignal.any([controller.signal,AbortSignal.timeout(35000)]),
    });
    const nextSid = res.headers.get('mcp-session-id');
    if(res.ok && nextSid && rpc.method==='initialize'){sessionId=nextSid;active=conn}

    if (res.status === 202 || res.status === 204) {
      return;
    }
    const text = await res.text();
    if (!res.ok) {
      if (rpc.id !== undefined) {
        sendStdout({
          jsonrpc: '2.0',
          id: rpc.id,
          error: { code: -32002, message: `中枢 MCP 返回 HTTP ${res.status}: ${text.slice(0, 160)}` },
        });
      }
      return;
    }
    if (text.trim()) {
      process.stdout.write(text.trim() + '\n');
    }
  } catch (err) {
    if (rpc.id !== undefined) {
      sendStdout({
        jsonrpc: '2.0',
        id: rpc.id,
        error: { code: -32003, message: `无法连接中枢本机 MCP (${conn.url}): ${err.message}` },
      });
    }
  }
}

const rl = readline.createInterface({ input: process.stdin, crlfDelay: Infinity });
let chain = Promise.resolve();
rl.on('line', (line) => {
  chain = chain.then(() => forwardLine(line)).catch(()=>{
    if(!closing)sendStdout({jsonrpc:'2.0',id:null,error:{code:-32603,message:'本机 MCP 请求失败'}})
  });
});

async function releaseSession(){
  const conn=active, sid=sessionId
  active=undefined
  sessionId=''
  if(conn && sid) try{
    await fetch(conn.url,{method:'DELETE',redirect:'error',signal:AbortSignal.timeout(1500),
      headers:{Authorization:'Bearer '+conn.token,'MCP-Session-Id':sid}})
  }catch{}
}
async function closeSession(){
  if(closing)return
  closing=true
  controller.abort()
  await releaseSession()
}
// EOF may follow the last request in the same read. Finish accepted lines before DELETE.
rl.once('close',()=>{void chain.finally(closeSession)})
for(const sig of ['SIGINT','SIGTERM']) process.once(sig,()=>{void closeSession().finally(()=>process.exit(0))})
