import assert from "node:assert/strict";
import { once } from "node:events";
import { test } from "node:test";
import { createServer } from "vite";

test("development entry point serves the real SDK from a loopback-only server", async () => {
  const server = await createServer({
    server: { hmr: false, open: false }, logLevel: "error",
    optimizeDeps: { noDiscovery: true, include: [] },
  });
  try {
    assert.equal(server.config.server.host, "127.0.0.1");
    assert.equal(server.config.server.strictPort, true);
    const socket = server.httpServer;
    socket.listen(0, "127.0.0.1");
    await once(socket, "listening");
    const url = "http://127.0.0.1:" + socket.address().port;
    for (const [path, text] of [["/", "/dev/main.tsx"], ["/dev/main.tsx", "createStudioApp"],
      ["/core/index.ts", "plugin-app-mount"], ["/shared/frontend/src/shared/ime.ts", "isImeComposing"]]) {
      const res = await fetch(url + path);
      assert.equal(res.status, 200, path);
      assert((await res.text()).includes(text), path);
    }
  } finally {
    await server.close();
  }
});
