/**
 * Stdio MCP proxy for the hosted MaynorAI article-sync server.
 * Forwards JSON-RPC messages to https://editor.maynor1024.live/mcp
 * with a personal API key. This only manages cloud drafts; it does not
 * publish to WeChat, Zhihu, Bilibili, or other platforms.
 */
const DEFAULT_URL = "https://editor.maynor1024.live/mcp";
const KEYS_URL = "https://editor.maynor1024.live/settings/apikeys";

function getApiKey() {
  return (
    process.env.MAYNORAI_API_KEY ||
    process.env.ARTICLE_SYNC_API_KEY ||
    process.env.MCP_API_KEY ||
    ""
  ).trim();
}

function getUrl() {
  return (process.env.MAYNORAI_MCP_URL || DEFAULT_URL).trim();
}

function writeMessage(message) {
  const json = Buffer.from(JSON.stringify(message), "utf8");
  const header = Buffer.from(`Content-Length: ${json.length}\r\n\r\n`, "utf8");
  process.stdout.write(Buffer.concat([header, json]));
}

function rpcError(id, code, message) {
  return { jsonrpc: "2.0", id: id ?? null, error: { code, message } };
}

export async function postToRemote(url, apiKey, payload) {
  const res = await fetch(url, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      authorization: "Bearer " + apiKey,
      accept: "application/json"
    },
    body: JSON.stringify(payload)
  });
  const text = await res.text();
  if (!text) {
    if (res.status === 202) return null;
    throw new Error(`Empty response from MCP (HTTP ${res.status})`);
  }
  let data;
  try {
    data = JSON.parse(text);
  } catch {
    throw new Error(`Non-JSON response from MCP (HTTP ${res.status})`);
  }
  if (res.status === 401) {
    const msg = data && (data.message || data.error) ? (data.message || data.error) : "Unauthorized";
    throw new Error(`${msg}. Create a key at ${KEYS_URL} and set MAYNORAI_API_KEY.`);
  }
  if (!res.ok && data && typeof data === "object" && data.jsonrpc !== "2.0") {
    throw new Error(`MCP HTTP ${res.status}: ${text.slice(0, 300)}`);
  }
  return data;
}

async function dispatch(payload, url, apiKey) {
  const messages = Array.isArray(payload) ? payload : [payload];
  const id = messages[0] && "id" in messages[0] ? messages[0].id : null;
  if (!apiKey) {
    return rpcError(id, -32000, `Missing MAYNORAI_API_KEY. Create a key at ${KEYS_URL}.`);
  }
  return postToRemote(url, apiKey, payload);
}

export async function runStdio(opts = {}) {
  const url = opts.url || getUrl();
  const apiKey = opts.apiKey !== undefined ? opts.apiKey : getApiKey();
  const stdin = opts.stdin || process.stdin;
  stdin.setEncoding("utf8");
  let buf = "";
  let expected = null;

  const consume = async () => {
    while (true) {
      if (expected == null) {
        const sep = buf.indexOf("\r\n\r\n");
        const sep2 = sep === -1 ? buf.indexOf("\n\n") : sep;
        if (sep2 === -1) {
          // Bare JSON line fallback
          const nl = buf.indexOf("\n");
          if (nl === -1) return;
          const line = buf.slice(0, nl).trim();
          buf = buf.slice(nl + 1);
          if (line.startsWith("{") || line.startsWith("[")) {
            await handleRaw(line);
          }
          continue;
        }
        const header = buf.slice(0, sep2);
        const skip = buf[sep2] === "\r" ? 4 : 2;
        const m = /Content-Length:\s*(\d+)/i.exec(header);
        buf = buf.slice(sep2 + skip);
        if (!m) continue;
        expected = Number(m[1]);
      }
      if (buf.length < expected) return;
      const raw = buf.slice(0, expected);
      buf = buf.slice(expected);
      expected = null;
      await handleRaw(raw);
    }
  };

  async function handleRaw(raw) {
    let payload;
    try {
      payload = JSON.parse(raw);
    } catch {
      writeMessage(rpcError(null, -32700, "Parse error"));
      return;
    }
    try {
      const out = await dispatch(payload, url, apiKey);
      if (out == null) return;
      if (Array.isArray(out)) {
        for (const item of out) writeMessage(item);
      } else {
        writeMessage(out);
      }
    } catch (err) {
      const id = payload && typeof payload === "object" && "id" in payload ? payload.id : null;
      writeMessage(rpcError(id, -32000, err && err.message ? err.message : String(err)));
    }
  }

  stdin.on("data", (chunk) => {
    buf += chunk;
    consume().catch((err) => {
      writeMessage(rpcError(null, -32000, err && err.message ? err.message : String(err)));
    });
  });
}

const isMain = import.meta.url === `file://${process.argv[1]}` ||
  process.argv[1]?.endsWith("/stdio.mjs") ||
  process.argv[1]?.endsWith("/maynorai-article-sync-mcp");

if (isMain) {
  runStdio();
}
