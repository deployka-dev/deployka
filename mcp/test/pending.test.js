import assert from "node:assert/strict";
import { chmod, mkdir, mkdtemp, readdir, rm, symlink, utimes, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { createPendingStore } from "../src/pending.js";

test("pending journal serializes competing uploads and fails closed on damaged state", async (t) => {
  if (process.platform === "win32") return t.skip("private POSIX journal required");
  const home = await mkdtemp(path.join(os.tmpdir(), "mcp-pending-"));
  t.after(() => rm(home, { recursive: true, force: true }));
  const alias = path.join(os.tmpdir(), `mcp-workspace-alias-${path.basename(home)}`);
  await symlink(home, alias);
  t.after(() => rm(alias, { force: true }));
  const first = createPendingStore({ home, root: home });
  const second = createPendingStore({ home, root: alias });
  const id = "11223344-1122-4122-8122-112233445566";
  const other = "22334455-1122-4122-8122-112233445566";
  const results = await Promise.allSettled([first.begin(id), second.begin(other)]);
  assert.equal(results.filter((result) => result.status === "fulfilled").length, 1);
  await assert.rejects(first.assertClear());
  const dir = path.join(home, ".config", "deployka", "mcp-pending");
  const file = path.join(dir, (await readdir(dir))[0]);
  const winner = results[0].status === "fulfilled" ? id : other;
  await first.begin(winner);
  await first.resolve(winner === id ? other : id);
  await assert.rejects(first.assertClear());
  await writeFile(file, "secret damaged data");
  await assert.rejects(first.assertClear(), (error) => /Invalid MCP pending/.test(error.message) && !error.message.includes("secret"));
  await assert.rejects(first.begin(id));
  await chmod(file, 0o644);
  await assert.rejects(first.assertClear(), /Unsafe MCP pending/);
  await rm(file);
  await symlink(path.join(home, "missing"), file);
  await assert.rejects(first.assertClear());
  await assert.rejects(first.begin(id));
});

test("a stale inter-process lock is recovered after the process exits unexpectedly", async (t) => {
  if (process.platform === "win32") return t.skip("private POSIX journal required");
  const home = await mkdtemp(path.join(os.tmpdir(), "mcp-pending-stale-lock-"));
  t.after(() => rm(home, { recursive: true, force: true }));
  const store = createPendingStore({ home, root: home });
  await store.assertClear();

  const lockDirectory = path.join(home, ".config", "deployka", "mcp-pending.lock");
  await mkdir(lockDirectory);
  const stale = new Date(Date.now() - 60_000);
  await utimes(lockDirectory, stale, stale);

  await store.assertClear();
  await store.begin("11223344-1122-4122-8122-112233445566");
});
