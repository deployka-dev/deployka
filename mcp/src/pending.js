import { constants, promises as fs, realpathSync } from "node:fs";
import { createHash } from "node:crypto";
import os from "node:os";
import path from "node:path";
import lockFile from "proper-lockfile";
import { readBoundedFile, safeProjectId } from "./core.js";

// A crash during journal maintenance leaves a lock behind and fails closed.
export function createPendingStore({ home = os.homedir(), root = process.cwd() } = {}) {
  const name = createHash("sha256").update(realpathSync(root)).digest("hex");
  const dir = path.join(home, ".config", "deployka", "mcp-pending");
  const file = path.join(dir, name);

  async function setup() {
    const uid = typeof process.getuid === "function" ? process.getuid() : null;
    if (process.platform === "win32" || uid === null)
      throw new Error("Cannot verify private MCP pending-operation storage on this platform.");
    for (const directory of [path.join(home, ".config"), path.join(home, ".config", "deployka"), dir]) {
      await fs.mkdir(directory, { mode: 0o700 }).catch((error) => {
        if (error.code !== "EEXIST") throw error;
      });
      const stat = await fs.lstat(directory);
      const mask = directory === path.join(home, ".config") ? 0o022 : 0o077;
      if (!stat.isDirectory() || stat.isSymbolicLink() || stat.uid !== uid || (stat.mode & mask))
        throw new Error("MCP pending-operation directory is not verifiably private.");
    }
  }

  async function syncDirectory() {
    const handle = await fs.open(dir, constants.O_RDONLY);
    try { await handle.sync(); } finally { await handle.close(); }
  }

  async function locked(action) {
    await setup();
    let release;
    try {
      release = await lockFile(dir, { stale: 30_000, update: 10_000 });
    } catch (error) {
      if (error.code === "ELOCKED") throw new Error("Another MCP process is updating the pending-operation journal. Retry shortly.");
      throw error;
    }
    try { return await action(); } finally { await release(); }
  }

  async function read() {
    let handle;
    try { handle = await fs.open(file, constants.O_RDONLY | constants.O_NOFOLLOW); }
    catch (error) { if (error.code === "ENOENT") return null; throw error; }
    try {
      const stat = await handle.stat();
      if (!stat.isFile() || stat.uid !== process.getuid() || (stat.mode & 0o077)) throw new Error("Unsafe MCP pending-operation record.");
      let value;
      try {
        value = JSON.parse((await readBoundedFile(handle, 256, "Invalid MCP pending-operation record.")).toString("utf8"));
      } catch {
        throw new Error("Invalid MCP pending-operation record. Resolve it manually before uploading.");
      }
      if (!value || Object.keys(value).length !== 1) throw new Error("Invalid MCP pending-operation record.");
      return safeProjectId(value.operation_id);
    } finally { await handle.close(); }
  }

  return {
    async assertClear() {
      return locked(async () => {
        const id = await read();
        if (id) throw new Error(`An upload may have been accepted. Check get_status with operation_id ${id} before another upload.`);
      });
    },
    async begin(id) {
      safeProjectId(id);
      return locked(async () => {
        const existing = await read();
        if (existing === id) return;
        if (existing) throw new Error(`An upload may have been accepted. Check get_status with operation_id ${existing} before another upload.`);
        const handle = await fs.open(file, constants.O_WRONLY | constants.O_CREAT | constants.O_EXCL | constants.O_NOFOLLOW, 0o600);
        try { await handle.writeFile(JSON.stringify({ operation_id: id })); await handle.sync(); }
        finally { await handle.close(); }
        await syncDirectory();
      });
    },
    async resolve(id) {
      return locked(async () => {
        if ((await read()) === id) { await fs.unlink(file); await syncDirectory(); }
      });
    },
  };
}
