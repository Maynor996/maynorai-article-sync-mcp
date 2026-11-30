import { test } from "node:test";
import assert from "node:assert/strict";
import { postToRemote } from "../src/stdio.mjs";

test("missing key is rejected by the hosted MCP", async () => {
  let err;
  try {
    await postToRemote("https://editor.maynor1024.live/mcp", "sk_invalid_probe_key", {
      jsonrpc: "2.0",
      id: 1,
      method: "initialize",
      params: { protocolVersion: "2025-03-26", capabilities: {}, clientInfo: { name: "test", version: "0" } }
    });
  } catch (e) {
    err = e;
  }
  assert.ok(err);
  assert.match(String(err.message), /settings\/apikeys|Unauthorized|无效|invalid/i);
});
