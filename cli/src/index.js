#!/usr/bin/env node

import { ZipArchive } from "archiver";
import { createHash, randomUUID } from "node:crypto";
import { constants, promises as fs } from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawn } from "node:child_process";
import { createInterface } from "node:readline/promises";
import { stdin, stdout } from "node:process";
import { currentWindowsPrincipalSid, restrictWindowsAcl } from "./windows-acl.js";
import { readBoundedFile } from "./read-bounded-file.js";
import {
  assertApiCompatible,
  assertCliRoute,
  CLIENT_VERSION,
  CLIENT_VERSION_HEADER,
} from "./api-contract.js";
import { safeTerminalMultiline, safeTerminalText } from "./terminal-text.js";

let API_URL = resolveApiUrl(process.env.DEPLOYKA_API_URL, {
  allowLocal: Boolean(process.env.DEPLOYKA_API_URL),
});
const SERVICE = "Deployka CLI";
const PROJECT_DIR = path.join(process.cwd(), ".deployka");
const PROJECT_FILE = path.join(PROJECT_DIR, "project.json");
const OP_FILE = path.join(PROJECT_DIR, "operation.json");
const MAX_BYTES = 20 * 1024 * 1024;
const MAX_SOURCE_BYTES = MAX_BYTES;
const MAX_PROJECT_FILES = 300;
const MAX_PROJECT_DIRECTORIES = 4096;
const MAX_TOKEN_BYTES = 8192;
const MAX_PROJECT_METADATA_BYTES = 16 * 1024;
const ZIP_DATE = new Date("1980-01-01T00:00:00.000Z");
const REQUEST_TIMEOUT_MS = 30 * 1000;
const UPLOAD_TIMEOUT_MS = 3 * 60 * 1000;
const PROJECT_ID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const OPERATION_ID_RE = /^[A-Za-z0-9_-]{16,80}$/;
let windowsPrincipalSid;

function getWindowsPrincipalSid() {
  windowsPrincipalSid ||= currentWindowsPrincipalSid();
  return windowsPrincipalSid;
}

function operationFinished(status) {
  return [
    "running",
    "stopped",
    "failed",
    "expired",
    "cancelled",
    "needs_attention",
  ].includes(status);
}

function resolveApiUrl(
  configured = process.env.DEPLOYKA_API_URL,
  { allowLocal = false } = {},
) {
  if (!configured) return "https://deployka.dev";
  const url = new URL(configured);
  const allowed =
    (url.protocol === "https:" && url.hostname === "deployka.dev") ||
    (allowLocal &&
      url.protocol === "http:" &&
      ["localhost", "127.0.0.1"].includes(url.hostname));
  if (!allowed)
    throw new Error(
      "DEPLOYKA_API_URL must use https://deployka.dev or localhost for development.",
    );
  return url.origin;
}

function cliUrl(pathname) {
  return assertCliRoute(pathname, API_URL);
}

async function fetchWithTimeout(url, options, timeoutMs) {
  const timeout = AbortSignal.timeout(timeoutMs);
  const signal = options.signal
    ? typeof AbortSignal.any === "function"
      ? AbortSignal.any([options.signal, timeout])
      : options.signal
    : timeout;
  try {
    return await fetch(url, { ...options, signal });
  } catch (error) {
    if (error?.name === "TimeoutError" || error?.name === "AbortError") {
      throw new Error(
        `Deployka did not respond within ${Math.round(timeoutMs / 1000)} seconds. Check your connection and run \`npx deployka status\` before retrying.`,
      );
    }
    throw new Error(`Could not reach Deployka: ${error.message}`);
  }
}

function dashboardUrl(value) {
  const url = new URL(value, API_URL);
  if (url.origin !== API_URL) {
    throw new Error("Deployka returned an unexpected external dashboard URL.");
  }
  return url.href;
}

async function request(pathname, { token, timeoutMs, ...options } = {}) {
  const url = cliUrl(pathname);
  const headers = new Headers(options.headers || {});
  headers.set(CLIENT_VERSION_HEADER, CLIENT_VERSION);
  headers.set("X-Deployka-Client-Name", "Deployka CLI");
  headers.set("X-Deployka-Platform", process.platform);
  if (token) headers.set("Authorization", `Bearer ${token}`);
  const response = await fetchWithTimeout(
    url,
    { ...options, headers, redirect: "error" },
    timeoutMs || (options.body instanceof FormData ? UPLOAD_TIMEOUT_MS : REQUEST_TIMEOUT_MS),
  );
  assertApiCompatible(response.headers);
  const body = await response.json().catch(() => ({}));
  if (!response.ok) {
    const detail =
      typeof body.detail === "string"
        ? body.detail
        : JSON.stringify(body.detail || body);
    throw Object.assign(new Error(`${response.status}: ${detail}`), {
      status: response.status,
      detail: body.detail,
    });
  }
  return body;
}

async function keytar() {
  try {
    const module = await import("keytar");
    return module.default || module;
  } catch {
    return null;
  }
}

async function verifyCredentialDirectories(tokenFile, { create = false } = {}) {
  if (process.platform === "win32") {
    const tokenDir = path.dirname(tokenFile);
    const configDir = path.dirname(tokenDir);
    if (create) await fs.mkdir(configDir, { recursive: true });
    const configStat = await fs.lstat(configDir);
    if (!configStat.isDirectory() || configStat.isSymbolicLink()) {
      throw new Error(
        "Credential parent is not a real directory. Use system credential storage.",
      );
    }
    if (create)
      await fs.mkdir(tokenDir).catch((error) => {
        if (error.code !== "EEXIST") throw error;
      });
    const stat = await fs.lstat(tokenDir);
    if (!stat.isDirectory() || stat.isSymbolicLink()) {
      throw new Error(
        "Credential directory is not a real directory. Use system credential storage.",
      );
    }
    restrictWindowsAcl(tokenDir, {
      principalSid: getWindowsPrincipalSid(),
      directory: true,
    });
    return;
  }
  const uid = typeof process.getuid === "function" ? process.getuid() : null;
  if (uid === null)
    throw new Error("System credential storage is required on this platform.");
  const configDir = path.dirname(path.dirname(tokenFile));
  const tokenDir = path.dirname(tokenFile);
  for (const directory of [configDir, tokenDir]) {
    if (create)
      await fs.mkdir(directory, { mode: 0o700 }).catch((error) => {
        if (error.code !== "EEXIST") throw error;
      });
    const stat = await fs.lstat(directory);
    if (!stat.isDirectory() || stat.isSymbolicLink() || stat.uid !== uid) {
      throw new Error(
        "Credential directory is not owned by this user or is a symlink. Use system credential storage.",
      );
    }
    if (create) await fs.chmod(directory, 0o700);
    const checked = create ? await fs.lstat(directory) : stat;
    const unsafeMode =
      directory === tokenDir
        ? (checked.mode & 0o077) !== 0
        : (checked.mode & 0o022) !== 0;
    if (unsafeMode)
      throw new Error(
        "Credential directory permissions are not private. Fix ~/.config/deployka or use system credential storage.",
      );
  }
}

async function readToken({ allowPrompt = false } = {}) {
  const store = await keytar();
  if (store) {
    try {
      const token = await store.getPassword(SERVICE, os.userInfo().username);
      if (token) return token;
    } catch {
      // A broken native keychain must not prevent an explicitly approved fallback.
    }
  }
  const tokenFile = path.join(os.homedir(), ".config", "deployka", "token");
  try {
    await verifyCredentialDirectories(tokenFile);
  } catch (error) {
    if (error.code === "ENOENT")
      throw new Error("Not logged in. Run `npx deployka login`.");
    throw error;
  }
  try {
    let stat = await fs.lstat(tokenFile);
    if (!stat.isFile() || stat.isSymbolicLink())
      throw new Error(`Token path is not a regular file: ${tokenFile}`);
    if (process.platform === "win32") {
      restrictWindowsAcl(tokenFile, {
        principalSid: getWindowsPrincipalSid(),
      });
      const secured = await fs.lstat(tokenFile);
      if (
        !secured.isFile() ||
        secured.isSymbolicLink() ||
        secured.dev !== stat.dev ||
        secured.ino !== stat.ino
      ) {
        throw new Error(`Token file changed while securing its ACL: ${tokenFile}`);
      }
      stat = secured;
    }
    const handle = await fs.open(
      tokenFile,
      constants.O_RDONLY | (constants.O_NOFOLLOW || 0),
    );
    try {
      const opened = await handle.stat();
      if (
        !opened.isFile() ||
        opened.dev !== stat.dev ||
        opened.ino !== stat.ino
      )
        throw new Error(`Token file changed during validation: ${tokenFile}`);
      if (
        process.platform !== "win32" &&
        (opened.uid !== process.getuid() || (opened.mode & 0o077) !== 0)
      ) {
        throw new Error(`Token file permissions are not private: ${tokenFile}`);
      }
      if (opened.size > MAX_TOKEN_BYTES) {
        throw new Error("Token file exceeds the 8 KiB size limit.");
      }
      const token = (
        await readBoundedFile(
          handle,
          MAX_TOKEN_BYTES,
          "Token file exceeds the 8 KiB size limit.",
        )
      ).toString("utf8").trim();
      if (token) return token;
    } finally {
      await handle.close();
    }
    if (stat.size === 0) throw new Error(`Token file is empty: ${tokenFile}`);
    if (process.platform !== "win32" && (stat.mode & 0o077) !== 0) {
      throw new Error(`Token file permissions are too open: ${tokenFile}`);
    }
    throw new Error(`Could not read a valid token from ${tokenFile}`);
  } catch (error) {
    if (error.code !== "ENOENT") throw error;
  }
  if (allowPrompt) return null;
  throw new Error("Not logged in. Run `npx deployka login`.");
}

async function saveToken(token) {
  const store = await keytar();
  if (store) {
    try {
      await store.setPassword(SERVICE, os.userInfo().username, token);
      return;
    } catch {
      // Fall back only after asking before writing a local credential file.
    }
  }
  const consent = await terminalQuestion(
    "System credential storage is unavailable. Save the token in a user-only file? [y/N] ",
  );
  if (consent?.trim().toLowerCase() !== "y")
    throw new Error(
      "Login cancelled; no token was saved. Install a supported system keychain and retry.",
    );
  const file = path.join(os.homedir(), ".config", "deployka", "token");
  await verifyCredentialDirectories(file, { create: true });
  let handle;
  try {
    handle = await fs.open(
      file,
      constants.O_WRONLY |
        constants.O_CREAT |
        constants.O_EXCL |
        (constants.O_NOFOLLOW || 0),
      0o600,
    );
    await handle.writeFile(`${token}\n`, "utf8");
  } catch (error) {
    await handle?.close().catch(() => {});
    throw new Error(
      `Could not safely create the token file (${error.message}). No existing file was overwritten.`,
    );
  }
  await handle.close();
  if (process.platform === "win32") {
    try {
      restrictWindowsAcl(file, {
        principalSid: getWindowsPrincipalSid(),
      });
    } catch {
      await fs.rm(file, { force: true });
      throw new Error(
        "Could not restrict the token file to your Windows account; no token was saved.",
      );
    }
  } else {
    await fs.chmod(file, 0o600);
  }
}

async function removeToken() {
  const store = await keytar();
  if (store)
    await store
      .deletePassword(SERVICE, os.userInfo().username)
      .catch(() => false);
  const tokenFile = path.join(os.homedir(), ".config", "deployka", "token");
  try {
    await verifyCredentialDirectories(tokenFile);
    const stat = await fs.lstat(tokenFile);
    if (!stat.isFile() || stat.isSymbolicLink()) {
      throw new Error("Refusing to remove an unsafe CLI token path.");
    }
    if (typeof process.getuid === "function" && stat.uid !== process.getuid()) {
      throw new Error("Refusing to remove a token file owned by another user.");
    }
    await fs.unlink(tokenFile);
  } catch (error) {
    if (error.code !== "ENOENT") throw error;
  }
}

function openBrowser(url) {
  if (process.env.DEPLOYKA_NO_BROWSER === "1") return;
  const command =
    process.platform === "darwin"
      ? "open"
      : process.platform === "win32"
        ? "rundll32.exe"
        : "xdg-open";
  const args =
    process.platform === "win32" ? ["url.dll,FileProtocolHandler", url] : [url];
  const child = spawn(command, args, { detached: true, stdio: "ignore" });
  child.on("error", () => {});
  child.unref();
}

async function checkProjectDirectory({ create = false } = {}) {
  if (create) {
    await fs.mkdir(PROJECT_DIR, { recursive: true, mode: 0o700 });
  }
  let stat;
  try {
    stat = await fs.lstat(PROJECT_DIR);
  } catch (error) {
    if (!create && error.code === "ENOENT") return false;
    throw error;
  }
  if (!stat.isDirectory() || stat.isSymbolicLink()) {
    throw new Error(".deployka must be a real directory, not a symlink.");
  }
  if (typeof process.getuid === "function" && stat.uid !== process.getuid()) {
    throw new Error(".deployka is not owned by the current user.");
  }
  if (process.platform !== "win32" && (stat.mode & 0o077) !== 0) {
    throw new Error(
      ".deployka permissions are too open. Run `chmod 700 .deployka` and retry.",
    );
  }
  return true;
}

async function readProjectJson(file) {
  if (!(await checkProjectDirectory())) return null;
  let before;
  try {
    before = await fs.lstat(file);
  } catch (error) {
    if (error.code === "ENOENT") return null;
    throw error;
  }
  if (!before.isFile() || before.isSymbolicLink()) {
    throw new Error(
      `${path.basename(file)} must be a regular file, not a symlink.`,
    );
  }
  if (typeof process.getuid === "function" && before.uid !== process.getuid()) {
    throw new Error(`${path.basename(file)} is not owned by the current user.`);
  }
  let handle;
  try {
    handle = await fs.open(
      file,
      constants.O_RDONLY | (constants.O_NOFOLLOW || 0),
    );
    const opened = await handle.stat();
    if (
      !opened.isFile() ||
      opened.dev !== before.dev ||
      opened.ino !== before.ino
    ) {
      throw new Error(`${path.basename(file)} changed while being opened.`);
    }
    if (opened.size > MAX_PROJECT_METADATA_BYTES) {
      throw new Error(`${path.basename(file)} exceeds the local metadata size limit.`);
    }
    if (process.platform !== "win32" && (opened.mode & 0o077) !== 0) {
      await handle.chmod(0o600);
    }
    const data = await readBoundedFile(
      handle,
      MAX_PROJECT_METADATA_BYTES,
      `${path.basename(file)} exceeds the local metadata size limit.`,
    );
    if (data.length !== opened.size) {
      throw new Error(`${path.basename(file)} changed while being read.`);
    }
    return JSON.parse(data.toString("utf8"));
  } finally {
    await handle?.close();
  }
}

async function writeProjectJson(file, value, { exclusive = false } = {}) {
  await checkProjectDirectory({ create: true });
  try {
    const existing = await fs.lstat(file);
    if (existing.isSymbolicLink() || !existing.isFile()) {
      throw new Error(
        `${path.basename(file)} must be a regular file, not a symlink.`,
      );
    }
    if (
      typeof process.getuid === "function" &&
      existing.uid !== process.getuid()
    ) {
      throw new Error(
        `${path.basename(file)} is not owned by the current user.`,
      );
    }
    if (exclusive) throw new Error(`${path.basename(file)} already exists.`);
  } catch (error) {
    if (error.code !== "ENOENT") throw error;
  }
  const temporary = path.join(PROJECT_DIR, `.tmp-${randomUUID()}`);
  let handle;
  try {
    handle = await fs.open(
      temporary,
      constants.O_WRONLY |
        constants.O_CREAT |
        constants.O_EXCL |
        (constants.O_NOFOLLOW || 0),
      0o600,
    );
    await handle.writeFile(`${JSON.stringify(value, null, 2)}\n`, "utf8");
    await handle.sync();
    await handle.close();
    handle = null;
    await checkProjectDirectory();
    await fs.rename(temporary, file);
  } finally {
    await handle?.close().catch(() => {});
    await fs.rm(temporary, { force: true }).catch(() => {});
  }
}

async function login() {
  const device = await request("/api/cli/v1/device-code", { method: "POST" });
  // Do not put the user code in the URL: the approval page must never accept
  // a pre-filled code, so the user copies it from this terminal instead.
  const verify = new URL(dashboardUrl(device.verification_uri));
  console.log(
    `\nApprove this device in your browser: ${safeTerminalText(verify.href)}`,
  );
  console.log(
    `Code: ${safeTerminalText(device.user_code)}\nExpires in 10 minutes. Only approve a device you recognize.\n`,
  );
  openBrowser(verify.href);
  const deadline = Date.now() + device.expires_in * 1000;
  while (Date.now() < deadline) {
    await new Promise((resolve) => setTimeout(resolve, device.interval * 1000));
    const result = await request("/api/cli/v1/device-token", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ device_code: device.device_code }),
    });
    if (result.status === "authorized") {
      await saveToken(result.access_token);
      const me = await request("/api/cli/v1/me", {
        token: result.access_token,
      });
      console.log(`Logged in as ${safeTerminalText(me.name)}.`);
      return;
    }
    stdout.write(".");
  }
  throw new Error("Device authorization expired. Run login again.");
}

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

async function walk(root) {
  const result = [];
  const pendingDirectories = [""];
  let visitedDirectories = 0;
  while (pendingDirectories.length) {
    const relative = pendingDirectories.pop();
    visitedDirectories += 1;
    if (visitedDirectories > MAX_PROJECT_DIRECTORIES) {
      throw new Error("Project contains too many directories to scan safely.");
    }
    const directory = path.join(root, relative);
    const directoryStat = await fs.lstat(directory);
    if (!directoryStat.isDirectory() || directoryStat.isSymbolicLink()) {
      throw new Error(
        `Project directory changed while scanning: ${relative || "."}`,
      );
    }
    const realDirectory = await fs.realpath(directory);
    if (
      realDirectory !== root &&
      !realDirectory.startsWith(`${root}${path.sep}`)
    ) {
      throw new Error(`Project path escapes the workspace: ${relative || "."}`);
    }
    const entries = await fs.opendir(directory);
    for await (const entry of entries) {
      if (safeTerminalText(entry.name) !== entry.name) continue;
      const rel = path.posix.join(
        relative.split(path.sep).join("/"),
        entry.name,
      );
      if (entry.isSymbolicLink() || SECRET_NAME.test(entry.name)) continue;
      if (entry.isDirectory()) {
        if (SKIP_DIRS.has(entry.name)) continue;
        pendingDirectories.push(path.join(relative, entry.name));
        if (pendingDirectories.length > MAX_PROJECT_DIRECTORIES) {
          throw new Error("Project contains too many directories to scan safely.");
        }
      } else if (entry.isFile()) {
        result.push(rel);
        if (result.length > MAX_PROJECT_FILES) {
          throw new Error(
            `Project has more than ${MAX_PROJECT_FILES} deployable files.`,
          );
        }
      }
    }
  }
  return result;
}

async function zipProject() {
  const root = await fs.realpath(process.cwd());
  const files = (await walk(root)).sort();
  if (!files.length) throw new Error("No project files to upload.");
  const chunks = [];
  let archiveBytes = 0;
  let sourceBytes = 0;
  const archive = new ZipArchive({ zlib: { level: 6 } });
  const finished = new Promise((resolve, reject) => {
    archive.on("data", (chunk) => {
      archiveBytes += chunk.length;
      if (archiveBytes > MAX_BYTES) {
        archive.abort();
        reject(new Error("Archive exceeds the 20 MB limit."));
        return;
      }
      chunks.push(chunk);
    });
    archive.on("warning", reject);
    archive.on("error", reject);
    archive.on("end", resolve);
  });
  for (const file of files) {
    const absolute = path.join(root, file);
    const before = await fs.lstat(absolute);
    if (!before.isFile() || before.isSymbolicLink())
      throw new Error(`Project file changed while preparing: ${file}`);
    if (before.size > MAX_SOURCE_BYTES - sourceBytes)
      throw new Error("Project source exceeds the 20 MB preparation limit.");
    const handle = await fs.open(
      absolute,
      constants.O_RDONLY | (constants.O_NOFOLLOW || 0),
    );
    try {
      const opened = await handle.stat();
      if (!opened.isFile() || opened.dev !== before.dev || opened.ino !== before.ino) {
        throw new Error(`Project file changed while preparing: ${file}`);
      }
      if (opened.size > MAX_SOURCE_BYTES - sourceBytes)
        throw new Error("Project source exceeds the 20 MB preparation limit.");
      const data = await readBoundedFile(
        handle,
        MAX_SOURCE_BYTES - sourceBytes,
        "Project source exceeds the 20 MB preparation limit.",
      );
      sourceBytes += data.length;
      archive.append(data, { name: file, mode: opened.mode & 0o777, date: ZIP_DATE });
    } finally {
      await handle.close();
    }
  }
  await Promise.all([archive.finalize(), finished]);
  const data = Buffer.concat(chunks);
  if (data.length > MAX_BYTES)
    throw new Error(`Archive is ${formatBytes(data.length)}; limit is 20 MB.`);
  return { data, files };
}

function formatBytes(bytes) {
  return bytes < 1024 * 1024
    ? `${(bytes / 1024).toFixed(1)} KB`
    : `${(bytes / 1024 / 1024).toFixed(2)} MB`;
}

async function askEnv() {
  if (!stdin.isTTY) return {};
  const env = {};
  console.log(
    "Enter environment variable names. Leave the name empty when done. Values are hidden and no .env file is read.",
  );
  while (true) {
    const answer = await terminalQuestion("Name: ");
    if (answer === null)
      throw new Error("Input ended before ENV entry was complete.");
    const name = answer.trim();
    if (!name) break;
    if (stdin.isTTY && stdin.setRawMode) {
      env[name] = await hiddenQuestion(`Value for ${name}: `);
    } else {
      const value = await terminalQuestion(`Value for ${name}: `);
      if (value === null)
        throw new Error(`Input ended before the value for ${name} was entered.`);
      env[name] = value;
    }
  }
  return env;
}

async function terminalQuestion(prompt) {
  const rl = createInterface({ input: stdin, output: stdout });
  let answered = false;
  let onClose;
  const closed = new Promise((resolve) => {
    onClose = () => {
      if (!answered) resolve(null);
    };
    rl.once("close", onClose);
  });
  try {
    return await Promise.race([
      rl.question(prompt).then((answer) => {
        answered = true;
        return answer;
      }),
      closed,
    ]);
  } finally {
    rl.removeListener("close", onClose);
    rl.close();
  }
}

function hiddenQuestion(prompt) {
  return new Promise((resolve, reject) => {
    stdout.write(prompt);
    if (stdin.isTTY) stdin.setRawMode?.(true);
    let value = "";
    const onData = (chunk) => {
      const char = chunk.toString("utf8");
      if (char === "\r" || char === "\n") {
        stdin.off("data", onData);
        stdin.off("end", onEnd);
        if (stdin.isTTY) stdin.setRawMode?.(false);
        stdout.write("\n");
        resolve(value);
      } else if (char === "\u0003") {
        process.exit(130);
      } else if (char === "\u007f" || char === "\b") {
        value = value.slice(0, -1);
      } else {
        value += char;
      }
    };
    const onEnd = () => {
      stdin.off("data", onData);
      stdin.off("end", onEnd);
      if (stdin.isTTY) stdin.setRawMode?.(false);
      reject(new Error("Input ended before the hidden value was complete."));
    };
    stdin.on("data", onData);
    stdin.once("end", onEnd);
    stdin.resume();
  });
}

async function saveProject(projectId) {
  await writeProjectJson(PROJECT_FILE, {
    project_id: projectId,
    api_url: API_URL,
  });
}

function selectProjectApi(binding) {
  const explicitApi = process.env.DEPLOYKA_API_URL;
  const configured = explicitApi || binding?.api_url;
  if (configured)
    API_URL = resolveApiUrl(configured, { allowLocal: Boolean(explicitApi) });
}

async function deploy() {
  const token = await readToken();
  const binding = await readProjectJson(PROJECT_FILE);
  if (
    binding &&
    (typeof binding.project_id !== "string" ||
      !PROJECT_ID_RE.test(binding.project_id))
  ) {
    throw new Error(
      "The local Deployka project binding is invalid. Remove .deployka/project.json and link the project again.",
    );
  }
  selectProjectApi(binding);
  const { data, files } = await zipProject();
  console.log(`\n${files.length} files · ${formatBytes(data.length)} archive`);
  for (const file of files)
    console.log(`  ${safeTerminalText(file)}`);
  console.log("Review every file: filename filtering cannot detect all secrets.");
  let confirm;
  let name = "";
  const confirmation = await terminalQuestion(
    "\nUpload these source files to Deployka? [y/N] ",
  );
  if (confirmation === null)
    throw new Error("Input ended before confirmation. Run deploy in a terminal.");
  confirm = confirmation.trim().toLowerCase();
  if (confirm !== "y") return;
  if (!binding?.project_id) {
    const projectName = await terminalQuestion("Project name: ");
    if (projectName === null)
      throw new Error("Input ended before the project name was entered.");
    name = projectName.trim();
  }
  const env = binding?.project_id ? {} : await askEnv();
  const canonicalEnv = Object.fromEntries(
    Object.entries(env).sort(([left], [right]) => left.localeCompare(right)),
  );
  const envHash = createHash("sha256")
    .update(JSON.stringify(canonicalEnv))
    .digest("hex");
  const sha = createHash("sha256").update(data).digest("hex");
  let pending = await readProjectJson(OP_FILE);
  if (pending && !OPERATION_ID_RE.test(String(pending.operation_id || ""))) {
    throw new Error(
      "The local pending deploy operation is invalid. Remove .deployka/operation.json and link the project again.",
    );
  }
  if (
    pending &&
    (pending.archive_sha256 !== sha || pending.env_sha256 !== envHash)
  ) {
    throw new Error(
      "A previous deploy operation is pending for different source files or ENV. Run `npx deployka status` before starting another.",
    );
  }
  if (!pending) {
    pending = {
      operation_id: randomUUID(),
      archive_sha256: sha,
      env_sha256: envHash,
    };
    await writeProjectJson(OP_FILE, pending, { exclusive: true });
  }
  const form = new FormData();
  form.set("operation_id", pending.operation_id);
  form.set("archive_sha256", sha);
  if (!binding?.project_id) {
    form.set("project_name", name);
    form.set("env_vars", JSON.stringify(canonicalEnv));
  }
  form.set(
    "archive",
    new Blob([data], { type: "application/zip" }),
    "project.zip",
  );
  const route = binding?.project_id
    ? `/api/cli/v1/projects/${encodeURIComponent(binding.project_id)}/deploy`
    : "/api/cli/v1/deploy";
  let result;
  try {
    result = await request(route, { method: "POST", token, body: form });
  } catch (error) {
    if (error.status >= 400 && error.status < 500) {
      try {
        await request(
          `/api/cli/v1/operations/${encodeURIComponent(pending.operation_id)}`,
          { token },
        );
      } catch (lookupError) {
        if (lookupError.status === 404) await fs.rm(OP_FILE, { force: true });
      }
    }
    throw error;
  }
  if (result.project_id) await saveProject(result.project_id);
  if (operationFinished(result.status)) await fs.rm(OP_FILE, { force: true });
  console.log(
    `\nDeployka: ${safeTerminalText(result.status)}${result.project_id ? ` · project ${safeTerminalText(result.project_id)}` : ""}`,
  );
  if (result.project_id) {
    const deadline = Date.now() + 10 * 60 * 1000;
    let previous = result.status;
    let current = result;
    while (
      Date.now() < deadline &&
      ["deploying", "queued", "received"].includes(current.status)
    ) {
      await new Promise((resolve) => setTimeout(resolve, 3000));
      current = await request(
        `/api/cli/v1/operations/${encodeURIComponent(result.operation_id)}`,
        { token },
      );
      if (current.status !== previous) {
        console.log(
          `Deploy status: ${safeTerminalText(current.status)}${current.health ? ` · health ${safeTerminalText(current.health)}` : ""}`,
        );
        previous = current.status;
      }
      if (operationFinished(current.status)) break;
    }
    if (operationFinished(current.status)) await fs.rm(OP_FILE, { force: true });
    if (current.url) console.log(`Project URL: ${safeTerminalText(current.url)}`);
    if (current.health && current.health !== "healthy")
      console.log(`Runtime health: ${safeTerminalText(current.health)}`);
    if (["deploying", "queued", "received"].includes(current.status))
      console.log(
        "Build is still in progress. Run `npx deployka status` to check again.",
      );
    if (["stopped", "failed"].includes(current.status)) {
      console.log(
        "The project did not start. Run `npx deployka logs` for the sanitized runtime output.",
      );
      process.exitCode = 1;
    }
  }
  if (result.activation_url) {
    const url = dashboardUrl(result.activation_url);
    console.log(`Continue setup in your dashboard: ${safeTerminalText(url)}`);
    openBrowser(url);
  }
  if (result.error) {
    console.log(`Preflight: ${safeTerminalText(result.error)}`);
    process.exitCode = 1;
  }
}

async function status() {
  const binding = await readProjectJson(PROJECT_FILE);
  const pending = await readProjectJson(OP_FILE);
  if (!binding?.project_id && !pending?.operation_id)
    throw new Error(
      "No linked project or pending draft. Run `npx deployka deploy` first.",
    );
  selectProjectApi(binding);
  const token = await readToken();
  let result;
  if (pending?.operation_id) {
    try {
      result = await request(
        `/api/cli/v1/operations/${encodeURIComponent(pending.operation_id)}`,
        { token },
      );
    } catch (error) {
      if (error.status !== 404) throw error;
      throw new Error(
        "The pending deploy operation is not visible yet. Do not start a new operation or delete its ID; check status again, or contact Deployka support if it remains missing.",
      );
    }
  }
  if (!result) {
    result = await request(
      `/api/cli/v1/projects/${encodeURIComponent(binding.project_id)}`,
      { token },
    );
  }
  if (result.project_id && !binding?.project_id) {
    await saveProject(result.project_id);
  }
  if (pending && operationFinished(result.status)) {
    await fs.rm(OP_FILE, { force: true });
  }
  console.log(
    `${safeTerminalText(result.name || (result.project_id ? "Project linked" : "Draft"))}: ${safeTerminalText(result.status)}${result.health ? ` · health ${safeTerminalText(result.health)}` : ""}${result.url ? ` · ${safeTerminalText(result.url)}` : ""}`,
  );
  if (!result.project_id && result.draft_id)
    console.log(
      "Finish the draft in your Deployka dashboard, then run `npx deployka status` to link this folder.",
    );
}

async function logs() {
  const binding = await readProjectJson(PROJECT_FILE);
  if (!binding?.project_id)
    throw new Error("No linked project. Run `npx deployka deploy` first.");
  selectProjectApi(binding);
  const result = await request(
    `/api/cli/v1/projects/${encodeURIComponent(binding.project_id)}/logs`,
    { token: await readToken() },
  );
  console.log(
    result.logs ? safeTerminalMultiline(result.logs) : "No logs.",
  );
}

async function logout() {
  const token = await readToken();
  try {
    await request("/api/cli/v1/logout", { method: "POST", token });
    console.log("Logged out. This CLI token has been revoked.");
  } catch (error) {
    console.error(
      `Could not confirm server-side revocation (${safeTerminalText(error.message)}). Removing local token; revoke the device in Deployka Settings if it may be lost.`,
    );
  } finally {
    await removeToken();
  }
}

const command = process.argv[2];
const commands = { login, deploy, status, logs, logout };
const usage = [
  "Usage: npx deployka <command>",
  "",
  "Commands:",
  "  login   Sign in to your Deployka account in a browser",
  "  deploy  Create or update the project from this directory",
  "  status  Show the linked project's or pending deploy's status",
  "  logs    Show sanitized runtime logs for the linked project",
  "  logout  Revoke this CLI device token",
  "  --help  Show this help",
  "  --version  Show the installed CLI version",
].join("\n");
if (command === "--version" || command === "-v") {
  console.log(`deployka ${CLIENT_VERSION}`);
} else if (command === "--help" || command === "-h") {
  console.log(usage);
} else if (!commands[command]) {
  console.log(usage);
  process.exitCode = command ? 2 : 0;
} else {
  commands[command]().catch((error) => {
    console.error(`Deployka CLI: ${safeTerminalText(error.message)}`);
    process.exitCode = 1;
  });
}
