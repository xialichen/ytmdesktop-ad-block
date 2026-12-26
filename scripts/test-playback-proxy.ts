import assert from "node:assert/strict";
import { test } from "node:test";
import { readSubscription, readXrayExport, xrayVlessSettings, type ProxyNode } from "../src/main/services/playback-proxy/nodes";
import { runXray } from "../src/main/services/playback-proxy/xray";

const id = "8bf07e67-7c01-4765-8c42-851df340d475";
const link = `vless://${id}@example.org:443?type=tcp&security=tls&sni=example.org#local-test`;
// activeNodeId saved for this link before the Xray format change.
const savedId = "85209d28f61c524e9eda2477f8115bfff28590df953186fa0f9a3f279bb99178";
const stored = JSON.stringify(readSubscription(link).nodes[0]);
const user = { id, encryption: "none", flow: "xtls-rprx-vision", level: 1 };
const server = { address: "example.org", port: 443 };
const legacy = { vnext: [{ ...server, users: [user] }] };
const flat = { ...server, ...user };
const streamSettings = { network: "raw", security: "tls", tlsSettings: { serverName: server.address } };

function fromFile(settings: object) {
  return readXrayExport({ outbounds: [{ protocol: "vless", settings, streamSettings }] }, "test");
}

test("flattening a saved subscription keeps the selected node ID stable", () => {
  const node: ProxyNode = JSON.parse(stored);
  const settings = xrayVlessSettings(node.outbound.settings);
  assert.deepEqual(settings, { ...server, id, encryption: "none" });
  assert.equal(JSON.stringify(node), stored);
  assert.equal(node.id, savedId);
  const refreshed = readSubscription(Buffer.from(link).toString("base64")).nodes[0];
  assert.equal(refreshed.id, savedId);
});

test("legacy v2rayN users retain their settings and flat settings pass through", () => {
  const imported = fromFile(legacy);
  assert.ok(imported);
  assert.deepEqual(xrayVlessSettings(imported.outbound.settings), flat);
  assert.equal(xrayVlessSettings(flat), flat);
});

test("a legacy export must identify exactly one server and one user", () => {
  assert.equal(fromFile({ vnext: [...legacy.vnext, ...legacy.vnext] }), undefined);
  for (const users of [[], [null], [user, user]]) {
    assert.equal(fromFile({ vnext: [{ ...server, users }] }), undefined);
  }
});

// Set YTMD_TEST_XRAY to the Xray binary to exercise the real launcher.
const xray = process.env.YTMD_TEST_XRAY;
test("Xray accepts saved subscription nodes and both v2rayN formats", { skip: !xray }, async () => {
  // runXray only negotiates SOCKS on loopback. No connection to the example server is needed.
  assert.ok(xray);
  const saved: ProxyNode = JSON.parse(stored);
  for (const node of [saved, fromFile(legacy), fromFile(flat)]) {
    assert.ok(node);
    const { child, proxyRules } = await runXray(xray, node.outbound, new Set(), AbortSignal.timeout(6000));
    try {
      assert.match(proxyRules, /^socks5:\/\/127\.0\.0\.1:\d+$/);
    } finally {
      child.kill();
    }
  }
});
