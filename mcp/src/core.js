import { ZipArchive } from "archiver";
import { constants, promises as fs } from "node:fs";
import { createHash, randomUUID } from "node:crypto";
import os from "node:os";
import path from "node:path";
import {
  assertApiCompatible,
  CLIENT_VERSION,
  CLIENT_VERSION_HEADER,
} from "./api-contract.js";

export { CLIENT_VERSION };
export const MAX_ARCHIVE_BYTES = 20 * 1024 * 1024;
export const MAX_PROJECT_FILES = 300;
export const MAX_SOURCE_BYTES = MAX_ARCHIVE_BYTES;
export const MAX_CLI_TOKEN_BYTES = 8192;
export const PREP_TTL_MS = 10 * 60 * 1000;
const READ_CHUNK_BYTES = 64 * 1024;
const MAX_PROJECT_DIRECTORIES = 4096;
const TOKEN_SERVICE = "Deployka CLI";
const REQUEST_TIMEOUT_MS = 30 * 1000;
const UPLOAD_TIMEOUT_MS = 3 * 60 * 1000;
const SKIP_DIRS = new Set([
  ".git",
  ".deployka",
  "node_modules",
  ".venv",
  "venv",
  "__pycache__",
  ".next",
  ".nuxt",
  ".output",
  ".cache",
  ".turbo",
  ".aws",
  ".ssh",
  ".gnupg",
  ".kube",
  ".docker",
  "dist",
  "build",
  "out",
  "target",
  "coverage",
  ".tox",
]);
const SECRET_NAME =
  /^\.env|^\.npmrc$|^\.pypirc$|\.pem$|\.key$|\.p12$|\.pfx$|\.token$|\.asc$|\.tfstate($|\.)|id_(rsa|dsa|ed25519|ecdsa)|credentials?($|\.)|secrets?($|\.)|service-account.*\.json$|^\.dockerconfigjson$/i;

export function resolveApiUrl(configured = process.env.DEPLOYKA_API_URL) {
  if (!configured) return "https://deployka.dev";
  const url = new URL(configured);
  const valid =
    (url.protocol === "https:" && url.hostname === "deployka.dev") ||
    (url.protocol === "http:" &&
      ["localhost", "127.0.0.1"].includes(url.hostname));
  if (!valid || url.username || url.password || url.search || url.hash) {
    throw new Error(
      "API URL must be https://deployka.dev or an explicit localhost URL.",
    );
  }
  return url.origin;
}

export function safeProjectId(value) {
  if (
    typeof value !== "string" ||
    !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(
      value,
    )
  ) {
    throw new Error("Invalid project ID.");
  }
  return value;
}

export function safeOperationId(value) {
  if (typeof value !== "string" || !/^[A-Za-z0-9_-]{16,80}$/.test(value)) {
    throw new Error("Invalid operation ID.");
  }
  return value;
}

export function safeProjectName(value) {
  const name = typeof value === "string" ? value.trim() : "";
  const hasControlCharacter = [...name].some((character) => {
    const codePoint = character.codePointAt(0) ?? 0;
    return codePoint < 32 || codePoint === 127;
  });
  if (name.length < 2 || name.length > 64 || hasControlCharacter) {
    throw new Error("Project name must be 2 to 64 characters.");
  }
  return name;
}

export async function readBoundedFile(handle, maxBytes, errorMessage) {
  if (!Number.isSafeInteger(maxBytes) || maxBytes < 0) {
    throw new RangeError("maxBytes must be a non-negative safe integer.");
  }

  const chunks = [];
  let total = 0;
  while (true) {
    const buffer = Buffer.allocUnsafe(
      Math.min(READ_CHUNK_BYTES, maxBytes - total + 1),
    );
    const { bytesRead } = await handle.read(buffer, 0, buffer.length, null);
    if (bytesRead === 0) break;
    total += bytesRead;
    if (total > maxBytes) throw new Error(errorMessage);
    chunks.push(buffer.subarray(0, bytesRead));
  }

  return Buffer.concat(chunks, total);
}

export async function readCliToken({
  home = os.homedir(),
  keychain = null,
} = {}) {
  let store = keychain;
  if (!store) {
    try {
      const module = await import("keytar");
      store = module.default || module;
    } catch {
      store = null;
    }
  }
  if (store) {
    try {
      const token = await store.getPassword(
        TOKEN_SERVICE,
        os.userInfo().username,
      );
      if (token) return token;
    } catch {
      // The shared CLI fallback is checked below with strict file permissions.
    }
  }
  const file = path.join(home, ".config", "deployka", "token");
  const userId = typeof process.getuid === "function" ? process.getuid() : null;
  if (process.platform === "win32" || userId === null) {
    throw new Error(
      "Use system credential storage for MCP authentication on this platform.",
    );
  }
  const configDir = path.dirname(path.dirname(file));
  const tokenDir = path.dirname(file);
  if (
    !(await fs.lstat(configDir).catch((error) => {
      if (error.code === "ENOENT") return null;
      throw error;
    }))
  )
    throw new Error("Not logged in. Run `npx deployka login` first.");
  for (const directory of [configDir, tokenDir]) {
    const directoryStat = await fs.lstat(directory).catch((error) => {
      if (error.code === "ENOENT") return null;
      throw error;
    });
    if (!directoryStat && directory === tokenDir)
      throw new Error("Not logged in. Run `npx deployka login` first.");
    const unsafeMode =
      directory === tokenDir
        ? (directoryStat?.mode & 0o077) !== 0
        : (directoryStat?.mode & 0o022) !== 0;
    if (
      !directoryStat ||
      !directoryStat.isDirectory() ||
      directoryStat.isSymbolicLink() ||
      directoryStat.uid !== userId ||
      unsafeMode
    ) {
      throw new Error(
        "The CLI credential directory is not verifiably private. Use system credential storage or run `npx deployka login` again.",
      );
    }
  }
  let handle;
  try {
    handle = await fs.open(file, constants.O_RDONLY | constants.O_NOFOLLOW);
  } catch (error) {
    if (error.code === "ENOENT")
      throw new Error("Not logged in. Run `npx deployka login` first.");
    throw error;
  }
  try {
    const stat = await handle.stat();
    if (!stat.isFile() || stat.uid !== userId || (stat.mode & 0o077) !== 0) {
      throw new Error(
        "The CLI token file is not verifiably private. Use system credential storage or run `npx deployka login` again.",
      );
    }
    if (stat.size > MAX_CLI_TOKEN_BYTES) {
      throw new Error("CLI token file exceeds the 8 KiB size limit.");
    }
    const token = (
      await readBoundedFile(
        handle,
        MAX_CLI_TOKEN_BYTES,
        "CLI token file exceeds the 8 KiB size limit.",
      )
    ).toString("utf8").trim();
    if (!token)
      throw new Error(
        "CLI token file is empty. Run `npx deployka login` again.",
      );
    return token;
  } finally {
    await handle.close();
  }
}

function excludedPath(relative) {
  const parts = relative.split("/");
  return parts.some((part) => SKIP_DIRS.has(part) || SECRET_NAME.test(part));
}

export async function listProjectFiles(root = process.cwd()) {
  const realRoot = await fs.realpath(root);
  const result = [];
  const pendingDirectories = [""];
  let visitedDirectories = 0;
  while (pendingDirectories.length) {
    const relative = pendingDirectories.pop();
    visitedDirectories += 1;
    if (visitedDirectories > MAX_PROJECT_DIRECTORIES) {
      throw new Error("Project contains too many directories to scan safely.");
    }
    const directory = path.join(realRoot, relative);
    const directoryStat = await fs.lstat(directory);
    if (!directoryStat.isDirectory() || directoryStat.isSymbolicLink()) {
      throw new Error(
        `Project directory changed while scanning: ${relative || "."}`,
      );
    }
    const realDirectory = await fs.realpath(directory);
    if (
      realDirectory !== realRoot &&
      !realDirectory.startsWith(`${realRoot}${path.sep}`)
    ) {
      throw new Error(`Project path escapes the workspace: ${relative || "."}`);
    }
    const entries = await fs.opendir(directory);
    for await (const entry of entries) {
      if (
        [...entry.name].some((character) => {
          const codePoint = character.codePointAt(0) ?? 0;
          return codePoint < 32 || codePoint === 127;
        })
      )
        continue;
      const rel = path.posix.join(
        relative.split(path.sep).join("/"),
        entry.name,
      );
      if (excludedPath(rel) || entry.isSymbolicLink()) continue;
      if (entry.isDirectory()) {
        pendingDirectories.push(path.join(relative, entry.name));
        if (pendingDirectories.length > MAX_PROJECT_DIRECTORIES) {
          throw new Error("Project contains too many directories to scan safely.");
        }
      } else if (entry.isFile()) {
        result.push(rel);
        if (result.length > MAX_PROJECT_FILES) {
          throw new Error(
            `Project has more than ${MAX_PROJECT_FILES} deployable files. Reduce the source set and prepare again.`,
          );
        }
      }
    }
  }
  return { root: realRoot, files: result.sort() };
}

async function archiveFiles(snapshot) {
  const chunks = [];
  let size = 0;
  const archive = new ZipArchive({ zlib: { level: 6 } });
  const complete = new Promise((resolve, reject) => {
    archive.on("data", (chunk) => {
      size += chunk.length;
      if (size > MAX_ARCHIVE_BYTES) {
        archive.abort();
        reject(new Error("Project archive exceeds the 20 MB limit."));
      } else chunks.push(chunk);
    });
    archive.on("warning", reject);
    archive.on("error", reject);
    archive.on("end", resolve);
  });
  for (const [file, entry] of snapshot)
    archive.append(entry.data, { name: file, mode: entry.mode });
  await Promise.all([archive.finalize(), complete]);
  return Buffer.concat(chunks);
}

async function snapshotFiles(root, files) {
  const snapshot = new Map();
  let sourceBytes = 0;
  for (const file of files) {
    const absolute = path.join(root, file);
    const stat = await fs.lstat(absolute);
    if (!stat.isFile() || stat.isSymbolicLink())
      throw new Error(`Project changed while preparing: ${file}`);
    const handle = await fs.open(
      absolute,
      constants.O_RDONLY | (constants.O_NOFOLLOW || 0),
    );
    let data;
    try {
      const opened = await handle.stat();
      if (
        !opened.isFile() ||
        opened.dev !== stat.dev ||
        opened.ino !== stat.ino
      ) {
        throw new Error(`Project file changed while preparing: ${file}`);
      }
      const remainingBytes = MAX_SOURCE_BYTES - sourceBytes;
      if (opened.size > remainingBytes) {
        throw new Error(
          `Project source exceeds the ${MAX_SOURCE_BYTES / 1024 / 1024} MB preparation limit.`,
        );
      }
      data = await readBoundedFile(
        handle,
        remainingBytes,
        `Project source exceeds the ${MAX_SOURCE_BYTES / 1024 / 1024} MB preparation limit.`,
      );
      if (data.length !== opened.size) {
        throw new Error(`Project file changed while preparing: ${file}`);
      }
    } finally {
      await handle.close();
    }
    sourceBytes += data.length;
    snapshot.set(file, {
      hash: createHash("sha256").update(data).digest("hex"),
      data,
      mode: stat.mode & 0o777,
    });
  }
  return snapshot;
}

export async function prepareArchive(root = process.cwd()) {
  const { root: realRoot, files } = await listProjectFiles(root);
  if (!files.length) throw new Error("No deployable project files were found.");
  if (files.length > MAX_PROJECT_FILES)
    throw new Error(
      `Project has more than ${MAX_PROJECT_FILES} deployable files. Reduce the source set and prepare again.`,
    );
  const snapshot = await snapshotFiles(realRoot, files);
  const archive = await archiveFiles(snapshot);
  const archiveHash = createHash("sha256").update(archive).digest("hex");
  const fileHashes = new Map(
    [...snapshot].map(([file, entry]) => [file, entry.hash]),
  );
  return {
    preparation_id: randomUUID(),
    operation_id: randomUUID(),
    root: realRoot,
    files,
    file_hashes: fileHashes,
    archive,
    archive_sha256: archiveHash,
    expires_at: Date.now() + PREP_TTL_MS,
  };
}

export async function verifyPreparedFiles(preparation) {
  if (Date.now() > preparation.expires_at)
    throw new Error("Preparation expired. Run prepare_deploy again.");
  const { root, files } = await listProjectFiles(preparation.root);
  if (
    root !== preparation.root ||
    files.length !== preparation.files.length ||
    files.some((file, i) => file !== preparation.files[i])
  ) {
    throw new Error(
      "Project contents changed after preparation. Prepare the deploy again to review the new files.",
    );
  }
  const current = await snapshotFiles(root, files);
  for (const file of files) {
    if (current.get(file).hash !== preparation.file_hashes.get(file)) {
      throw new Error(
        `Project file changed after preparation: ${file}. Prepare the deploy again.`,
      );
    }
  }
  return true;
}

export function createApiClient({
  apiUrl = resolveApiUrl(),
  token,
  fetchImpl = fetch,
  timeoutMs,
} = {}) {
  if (!token) throw new Error("Not logged in. Run `npx deployka login` first.");
  const base = resolveApiUrl(apiUrl);
  return async (route, options = {}) => {
    let url;
    try {
      url = new URL(route, base);
    } catch {
      throw new Error("Refusing a non-CLI API route.");
    }
    if (
      url.origin !== base ||
      !url.pathname.startsWith("/api/cli/v1/") ||
      /(^|\/)\.\.?(\/|$)|%2e|%2f|%5c/i.test(route)
    )
      throw new Error("Refusing a non-CLI API route.");
    const headers = new Headers(options.headers || {});
    headers.set(CLIENT_VERSION_HEADER, CLIENT_VERSION);
    headers.set("Authorization", `Bearer ${token}`);
    const timeout = AbortSignal.timeout(
      timeoutMs || (options.body instanceof FormData ? UPLOAD_TIMEOUT_MS : REQUEST_TIMEOUT_MS),
    );
    const signal = options.signal
      ? typeof AbortSignal.any === "function"
        ? AbortSignal.any([options.signal, timeout])
        : options.signal
      : timeout;
    let response;
    try {
      response = await fetchImpl(url, {
        ...options,
        headers,
        redirect: "error",
        signal,
      });
    } catch (error) {
      if (error?.name === "TimeoutError" || error?.name === "AbortError")
        throw new Error(
          `Deployka did not respond within ${Math.round((timeoutMs || REQUEST_TIMEOUT_MS) / 1000)} seconds. Check get_status before retrying.`,
        );
      throw new Error(`Could not reach Deployka: ${error.message}`);
    }
    assertApiCompatible(response.headers);
    const data = await response.json().catch(() => ({}));
    if (!response.ok) {
      const detail =
        typeof data.detail === "string"
          ? data.detail
          : JSON.stringify(data.detail || data);
      throw Object.assign(new Error(`Deployka API ${response.status}: ${detail}`), {
        status: response.status,
      });
    }
    return data;
  };
}

export function createPreparationStore({ now = () => Date.now() } = {}) {
  let current = null;
  let timer = null;
  return {
    put(value) {
      if (timer) clearTimeout(timer);
      current = value;
      const id = value.preparation_id;
      timer = setTimeout(
        () => {
          if (current?.preparation_id === id) current = null;
          timer = null;
        },
        Math.max(0, value.expires_at - now()),
      );
      timer.unref?.();
      return value;
    },
    get(id) {
      if (!current || current.preparation_id !== id)
        throw new Error("Preparation not found. Run prepare_deploy again.");
      if (now() > current.expires_at) {
        current = null;
        throw new Error("Preparation expired. Run prepare_deploy again.");
      }
      return current;
    },
    clear() {
      if (timer) clearTimeout(timer);
      timer = null;
      current = null;
    },
  };
}

export function encodeArchiveForm({ preparation, projectName, projectId }) {
  const form = new FormData();
  form.set("operation_id", preparation.operation_id);
  form.set("archive_sha256", preparation.archive_sha256);
  if (!projectId) {
    form.set("project_name", safeProjectName(projectName));
    form.set("env_vars", "{}");
  }
  form.set(
    "archive",
    new Blob([preparation.archive], { type: "application/zip" }),
    "project.zip",
  );
  const route = projectId
    ? `/api/cli/v1/projects/${encodeURIComponent(safeProjectId(projectId))}/deploy`
    : "/api/cli/v1/deploy";
  return { route, form };
}
