import assert from "node:assert/strict";
import test from "node:test";
import { prepareExplorerStorage } from "./arithmos-explorer-storage.mjs";

test("Explorer storage grants the mounted data path to node before dropping root", async () => {
  const calls = [];
  const fsApi = {
    async mkdir(path, options) { calls.push(["mkdir", path, options]); },
    async chown(path, uid, gid) { calls.push(["chown", path, uid, gid]); },
  };
  const runtime = {
    getuid: () => 0,
    setgid(gid) { calls.push(["setgid", gid]); },
    setuid(uid) { calls.push(["setuid", uid]); },
  };

  const changed = await prepareExplorerStorage({
    dataDir: "/var/lib/arithmos/explorer-index",
    fsApi,
    runtime,
  });

  assert.equal(changed, true);
  assert.deepEqual(calls, [
    ["mkdir", "/var/lib/arithmos", { recursive: true }],
    ["chown", "/var/lib/arithmos", 1000, 1000],
    ["mkdir", "/var/lib/arithmos/explorer-index", { recursive: true }],
    ["chown", "/var/lib/arithmos/explorer-index", 1000, 1000],
    ["setgid", 1000],
    ["setuid", 1000],
  ]);
});

test("Explorer storage leaves non-root local runs unchanged", async () => {
  let filesystemUsed = false;
  const changed = await prepareExplorerStorage({
    dataDir: "/var/lib/arithmos/explorer-index",
    fsApi: {
      async mkdir() { filesystemUsed = true; },
      async chown() { filesystemUsed = true; },
    },
    runtime: { getuid: () => 1000 },
  });

  assert.equal(changed, false);
  assert.equal(filesystemUsed, false);
});

test("Explorer storage refuses root-owned data paths outside the volume", async () => {
  await assert.rejects(
    prepareExplorerStorage({
      dataDir: "/tmp/explorer-index",
      runtime: { getuid: () => 0 },
      fsApi: {
        async mkdir() { assert.fail("must not create an outside path"); },
        async chown() { assert.fail("must not change an outside path"); },
      },
    }),
    /must be inside \/var\/lib\/arithmos/,
  );
});
