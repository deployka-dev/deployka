import assert from "node:assert/strict";
import {
  chmod,
  mkdtemp,
  mkdir,
  rm,
  symlink,
  truncate,
  writeFile,
} from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import {
  createApiClient,
  createPreparationStore,
  encodeArchiveForm,
  listProjectFiles,
  MAX_CLI_TOKEN_BYTES,
  MAX_SOURCE_BYTES,
  prepareArchive,
  readCliToken,
  resolveApiUrl,
  safeOperationId,
  safeProjectId,
  safeProjectName,
  readBoundedFile,
  verifyPreparedFiles,
} from "../src/core.js";

function fakeHandle(contents) {
  let offset = 0;
  return {
    async read(buffer, bufferOffset, length) {
      const bytesRead = Math.min(length, contents.length - offset);
      if (bytesRead > 0) {
        contents.copy(buffer, bufferOffset, offset, offset + bytesRead);
        offset += bytesRead;
      }
      return { bytesRead };
    },
    get bytesConsumed() {
      return offset;
    },
  };
}

test("API origin is restricted to Deployka or explicit localhost", () => {
  assert.equal(resolveApiUrl(), "https://deployka.dev");
  assert.equal(
    resolveApiUrl("http://localhost:8000/path"),
    "http://localhost:8000",
  );
  assert.throws(() => resolveApiUrl("https://evil.example"));
  assert.throws(() => resolveApiUrl("https://deployka.dev.evil.example"));
  assert.throws(() => resolveApiUrl("https://u:p@deployka.dev"));
});

test(
  "POSIX fallback reads only a user-owned private CLI token and rejects loose permissions",
  { skip: process.platform === "win32" },
  async (t) => {
    const home = await mkdtemp(path.join(os.tmpdir(), "deployka-mcp-home-"));
    t.after(() => rm(home, { recursive: true, force: true }));
    const dir = path.join(home, ".config", "deployka");
    await mkdir(dir, { recursive: true, mode: 0o700 });
    const tokenPath = path.join(dir, "token");
    await writeFile(tokenPath, "approved-token\n", { mode: 0o600 });
    const keychain = { getPassword: async () => null };
    assert.equal(await readCliToken({ home, keychain }), "approved-token");
    await chmod(tokenPath, 0o644);
    await assert.rejects(
      readCliToken({ home, keychain }),
      /not verifiably private/,
    );
  },
);

test(
  "POSIX token fallback rejects an oversized file before reading it",
  { skip: process.platform === "win32" },
  async (t) => {
    const home = await mkdtemp(path.join(os.tmpdir(), "deployka-mcp-large-token-"));
    t.after(() => rm(home, { recursive: true, force: true }));
    const dir = path.join(home, ".config", "deployka");
    await mkdir(dir, { recursive: true, mode: 0o700 });
    const tokenPath = path.join(dir, "token");
    await writeFile(tokenPath, "x", { mode: 0o600 });
    await truncate(tokenPath, MAX_CLI_TOKEN_BYTES + 1);
    await assert.rejects(
      readCliToken({ home, keychain: { getPassword: async () => null } }),
      /exceeds the 8 KiB size limit/,
    );
  },
);

test("project identifiers and names are validated", () => {
  assert.equal(
    safeProjectId("a1b2c3d4-1111-4111-8111-123456789abc"),
    "a1b2c3d4-1111-4111-8111-123456789abc",
  );
  assert.throws(() => safeProjectId("../other"));
  assert.equal(safeProjectName("my app"), "my app");
  assert.throws(() => safeProjectName("x"));
  assert.throws(() => safeProjectName("bad\nname"));
});

test("bounded reader accepts the exact cap and stops one byte over", async () => {
  const exact = fakeHandle(Buffer.from("12345"));
  assert.deepEqual(
    await readBoundedFile(exact, 5, "too large"),
    Buffer.from("12345"),
  );
  assert.equal(exact.bytesConsumed, 5);

  const oversized = fakeHandle(Buffer.alloc(1024 * 1024, 0x61));
  await assert.rejects(
    readBoundedFile(oversized, 5, "source exceeds cap"),
    /source exceeds cap/,
  );
  assert.equal(oversized.bytesConsumed, 6);
});

test("workspace scan ignores credentials, dependencies, build outputs, and symlinks", async (t) => {
  const root = await mkdtemp(path.join(os.tmpdir(), "deployka-mcp-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  await writeFile(path.join(root, "app.js"), 'console.log("ok")');
  await writeFile(path.join(root, ".env.production"), "SECRET=hidden");
  await mkdir(path.join(root, "node_modules"), { recursive: true });
  await writeFile(path.join(root, "node_modules", "bad.js"), "ignored");
  await mkdir(path.join(root, "credentials"), { recursive: true });
  await writeFile(path.join(root, "credentials", "service-account.json"), "{}");
  await symlink(path.join(root, "app.js"), path.join(root, "linked.js"));
  const { files } = await listProjectFiles(root);
  assert.deepEqual(files, ["app.js"]);
});

test("archive is cached, limited, and rejects changed files before upload", async (t) => {
  const root = await mkdtemp(path.join(os.tmpdir(), "deployka-mcp-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  const file = path.join(root, "main.py");
  await writeFile(file, 'print("first")');
  const prepared = await prepareArchive(root);
  assert.ok(prepared.archive.length > 0);
  assert.equal(prepared.files[0], "main.py");
  await verifyPreparedFiles(prepared);
  await writeFile(file, 'print("changed")');
  await assert.rejects(
    verifyPreparedFiles(prepared),
    /changed after preparation/,
  );
});

test("file-count cap stops scanning after the first excess file", async (t) => {
  const root = await mkdtemp(path.join(os.tmpdir(), "deployka-mcp-many-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  for (let index = 0; index <= 300; index++) {
    await writeFile(path.join(root, `file-${String(index).padStart(3, "0")}.txt`), "x");
  }
  await assert.rejects(listProjectFiles(root), /more than 300 deployable files/);
});

test("directory-count cap bounds the whole scanned tree", async (t) => {
  const root = await mkdtemp(path.join(os.tmpdir(), "deployka-mcp-dirs-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  for (let parent = 0; parent < 1024; parent += 1) {
    const parentDir = path.join(root, `parent-${parent}`);
    await mkdir(parentDir);
    for (let child = 0; child < 4; child += 1) {
      await mkdir(path.join(parentDir, `child-${child}`));
    }
  }
  await assert.rejects(
    listProjectFiles(root),
    /too many directories to scan safely/,
  );
});

test("source-size cap rejects an oversized file from its opened metadata", async (t) => {
  const root = await mkdtemp(path.join(os.tmpdir(), "deployka-mcp-large-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  const file = path.join(root, "large.bin");
  await writeFile(file, "");
  await truncate(file, MAX_SOURCE_BYTES + 1);
  await assert.rejects(prepareArchive(root), /20 MB preparation limit/);
});

test("preparation store expires and never accepts another preparation ID", () => {
  let now = 100;
  const store = createPreparationStore({ now: () => now });
  store.put({ preparation_id: "first", expires_at: 200 });
  assert.equal(store.get("first").preparation_id, "first");
  assert.throws(() => store.get("other"), /not found/);
  now = 201;
  assert.throws(() => store.get("first"), /expired/);
});

test("new-project and update deploy requests use only the CLI API and never submit ENV from disk", () => {
  const prep = {
    operation_id: "11223344-1122-4122-8122-112233445566",
    archive_sha256: "a".repeat(64),
    archive: Buffer.from("zip"),
  };
  const created = encodeArchiveForm({
    preparation: prep,
    projectName: "Example app",
  });
  assert.equal(created.route, "/api/cli/v1/deploy");
  assert.equal(created.form.get("env_vars"), "{}");
  assert.equal(created.form.get("project_name"), "Example app");
  const updated = encodeArchiveForm({
    preparation: prep,
    projectId: "a1b2c3d4-1111-4111-8111-123456789abc",
  });
  assert.equal(
    updated.route,
    "/api/cli/v1/projects/a1b2c3d4-1111-4111-8111-123456789abc/deploy",
  );
  assert.equal(updated.form.get("env_vars"), null);
});

test("API client rejects redirect and routes outside the CLI scope", async () => {
  const request = createApiClient({
    token: "token",
    fetchImpl: async (_url, options) => {
      assert.equal(options.redirect, "error");
      assert.equal(options.headers.get("authorization"), "Bearer token");
      return new Response('{"ok":true}', {
        status: 200,
        headers: { "content-type": "application/json" },
      });
    },
  });
  assert.deepEqual(await request("/api/cli/v1/me"), { ok: true });
  await assert.rejects(request("/api/admin/users"), /non-CLI/);
});

test("API client rejects normalized paths that escape the CLI API", async () => {
  let called = false;
  const request = createApiClient({
    token: "token",
    fetchImpl: async () => {
      called = true;
      return new Response('{"ok":true}', { status: 200 });
    },
  });
  await assert.rejects(request("/api/cli/v1/../../admin/users"), /non-CLI/);
  await assert.rejects(request("/api/cli/v1/%2e%2e/admin"), /non-CLI/);
  assert.equal(called, false);
});

test("API client rejects an incompatible server API version before parsing", async () => {
  const request = createApiClient({
    token: "token",
    fetchImpl: async () =>
      new Response('{"ok":true}', {
        status: 200,
        headers: { "x-deployka-cli-api": "2" },
      }),
  });
  await assert.rejects(request("/api/cli/v1/me"), /not supported/);
});

test("operation identifiers are bounded before they reach a URL", () => {
  assert.equal(
    safeOperationId("11223344-1122-4122-8122-112233445566"),
    "11223344-1122-4122-8122-112233445566",
  );
  assert.throws(() => safeOperationId("../../admin"));
  assert.throws(() => safeOperationId("short"));
});
