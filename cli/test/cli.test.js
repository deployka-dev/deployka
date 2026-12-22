import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import {
  mkdtemp,
  mkdir,
  readFile,
  rm,
  symlink,
  truncate,
  writeFile,
} from "node:fs/promises";
import { spawn } from "node:child_process";
import { createServer as createHttpServer } from "node:http";
import os from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import Busboy from "busboy";
import yauzl from "yauzl";
import test from "node:test";

const entrypoint = fileURLToPath(new URL("../src/index.js", import.meta.url));
const projectId = "a1b2c3d4-1111-4111-8111-123456789abc";

function childEnvironment(extra = {}) {
  const env = {};
  for (const key of [
    "PATH",
    "HOME",
    "USER",
    "USERPROFILE",
    "APPDATA",
    "LOCALAPPDATA",
    "SystemRoot",
    "TEMP",
    "TMP",
  ]) {
    if (process.env[key]) env[key] = process.env[key];
  }
  return { ...env, ...extra };
}

async function installTestCredential(t, home, token) {
  if (process.platform === "win32") {
    const module = await import("keytar");
    const keytar = module.default || module;
    const username = os.userInfo().username;
    await keytar.setPassword("Deployka CLI", username, token);
    t.after(() => keytar.deletePassword("Deployka CLI", username));
    return;
  }
  await mkdir(path.join(home, ".config", "deployka"), {
    recursive: true,
    mode: 0o700,
  });
  await writeFile(
    path.join(home, ".config", "deployka", "token"),
    `${token}\n`,
    { mode: 0o600 },
  );
}

function zipEntries(buffer) {
  return new Promise((resolve, reject) => {
    yauzl.fromBuffer(buffer, { lazyEntries: true }, (error, zip) => {
      if (error) return reject(error);
      const names = [];
      zip.on("error", reject);
      zip.on("entry", (entry) => {
        names.push(entry.fileName);
        zip.readEntry();
      });
      zip.on("end", () => resolve(names));
      zip.readEntry();
    });
  });
}

function runCli(args, { cwd, env, input = "" }) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [entrypoint, ...args], {
      cwd,
      env,
      stdio: ["pipe", "pipe", "pipe"],
    });
    let stdout = "";
    let stderr = "";
    const responses = Array.isArray(input) ? [...input] : null;
    const promptResponses =
      input && typeof input === "object" && !Array.isArray(input)
        ? input
        : null;
    const sentPrompts = new Set();
    child.stdout.setEncoding("utf8").on("data", (chunk) => {
      stdout += chunk;
      if (!responses && !promptResponses) return;
      if (responses) {
        const prompts = [
          "Upload these source files to Deployka?",
          "Project name:",
          "System credential storage is unavailable.",
        ];
        for (const prompt of prompts) {
          if (stdout.includes(prompt) && !sentPrompts.has(prompt)) {
            sentPrompts.add(prompt);
            const response = responses.shift() || "";
            if (prompt === "Project name:") child.stdin.end(response);
            else child.stdin.write(response);
          }
        }
      } else {
        for (const [prompt, response] of Object.entries(promptResponses)) {
          if (stdout.includes(prompt) && !sentPrompts.has(prompt)) {
            sentPrompts.add(prompt);
            child.stdin.end(response);
          }
        }
      }
    });
    child.stderr.setEncoding("utf8").on("data", (chunk) => {
      stderr += chunk;
    });
    child.on("error", reject);
    child.on("close", (code) => resolve({ code, stdout, stderr }));
    if (!responses && !promptResponses) child.stdin.end(input);
  });
}

test("deploy uploads only filtered source, persists a secret-free binding, and status follows the operation", async (t) => {
  const root = await mkdtemp(path.join(os.tmpdir(), "deployka-cli-e2e-"));
  const home = path.join(root, "home");
  const project = path.join(root, "project");
  await mkdir(project);
  await installTestCredential(t, home, "test-cli-token");
  await writeFile(path.join(project, "main.py"), 'print("safe project")');
  await writeFile(
    path.join(project, ".env.production"),
    "PRIVATE_ENV_SENTINEL=must-not-upload",
  );
  await mkdir(path.join(project, "node_modules", "sample"), {
    recursive: true,
  });
  await writeFile(
    path.join(project, "node_modules", "sample", "index.js"),
    "ignored",
  );
  await mkdir(path.join(project, ".git"), { recursive: true });
  await writeFile(path.join(project, ".git", "config"), "ignored");
  t.after(() => rm(root, { recursive: true, force: true }));

  let deployCount = 0;
  let uploadedNames = [];
  let serverFailure = null;
  const apiServer = createHttpServer((request, response) => {
    const send = (status, body) => {
      response.writeHead(status, { "content-type": "application/json" });
      response.end(JSON.stringify(body));
    };
    if (request.headers.authorization !== "Bearer test-cli-token") {
      send(401, { detail: "bad test token" });
      return;
    }
    if (request.method === "POST" && request.url === "/api/cli/v1/deploy") {
      deployCount += 1;
      const form = Busboy({ headers: request.headers });
      const fields = {};
      const fileParts = [];
      form.on("field", (name, value) => {
        fields[name] = value;
      });
      form.on("file", (name, stream) => {
        const chunks = [];
        stream.on("data", (chunk) => chunks.push(chunk));
        stream.on("end", () => {
          if (name === "archive") fileParts.push(Buffer.concat(chunks));
        });
      });
      form.on("error", (error) => {
        serverFailure = error;
        send(400, { detail: "invalid multipart" });
      });
      form.on("close", async () => {
        try {
          assert.equal(fields.project_name, "CLI integration project");
          assert.equal(fields.env_vars, "{}");
          const archive = fileParts[0];
          assert.ok(archive?.length);
          assert.equal(
            fields.archive_sha256,
            createHash("sha256").update(archive).digest("hex"),
          );
          uploadedNames = await zipEntries(archive);
          send(200, {
            operation_id: fields.operation_id,
            project_id: projectId,
            status: "deploying",
          });
        } catch (error) {
          serverFailure = error;
          send(500, { detail: "archive assertion failed" });
        }
      });
      request.pipe(form);
      return;
    }
    if (
      request.method === "GET" &&
      request.url.startsWith("/api/cli/v1/operations/")
    ) {
      const operationId = request.url.split("/").at(-1);
      send(200, {
        operation_id: operationId,
        project_id: projectId,
        name: "CLI integration project",
        status: "running",
        health: "healthy",
        url: "https://cli-e2e.example.com",
      });
      return;
    }
    if (
      request.method === "GET" &&
      request.url === `/api/cli/v1/projects/${projectId}`
    ) {
      send(200, {
        id: projectId,
        name: "CLI integration project",
        status: "running",
        url: "https://cli-e2e.example.com",
      });
      return;
    }
    send(404, { detail: "unknown mock route" });
  });
  await new Promise((resolve) => apiServer.listen(0, "127.0.0.1", resolve));
  t.after(() => new Promise((resolve) => apiServer.close(resolve)));
  const address = apiServer.address();
  const env = childEnvironment({
    HOME: home,
    USER: os.userInfo().username,
    DEPLOYKA_API_URL: `http://127.0.0.1:${address.port}`,
  });

  const deployed = await runCli(["deploy"], {
    cwd: project,
    env,
    input: ["y\n", "CLI integration project\n"],
  });
  assert.equal(deployed.code, 0, deployed.stderr);
  assert.equal(deployCount, 1, JSON.stringify({ deployed, serverFailure }));
  assert.deepEqual(uploadedNames, ["main.py"]);
  assert.doesNotMatch(
    `${deployed.stdout}\n${deployed.stderr}`,
    /PRIVATE_ENV_SENTINEL|must-not-upload/,
  );

  const binding = JSON.parse(
    await readFile(path.join(project, ".deployka", "project.json"), "utf8"),
  );
  assert.deepEqual(binding, {
    project_id: projectId,
    api_url: `http://127.0.0.1:${address.port}`,
  });
  assert.doesNotMatch(
    JSON.stringify(binding),
    /test-cli-token|PRIVATE_ENV_SENTINEL/,
  );
  assert.match(deployed.stdout, /health healthy/);
  assert.match(deployed.stdout, /https:\/\/cli-e2e\.example\.com/);
  assert.equal(serverFailure, null);
  await assert.rejects(
    readFile(path.join(project, ".deployka", "operation.json"), "utf8"),
    { code: "ENOENT" },
  );

  const status = await runCli(["status"], { cwd: project, env });
  assert.equal(status.code, 0, status.stderr);
  assert.match(status.stdout, /running/);
});

test("retry keeps the operation ID and archive hash after a server error", async (t) => {
  const root = await mkdtemp(path.join(os.tmpdir(), "deployka-cli-retry-"));
  const home = path.join(root, "home");
  const project = path.join(root, "project");
  await mkdir(project);
  await installTestCredential(t, home, "test-cli-token");
  await writeFile(path.join(project, "main.py"), "print('same source')");
  t.after(() => rm(root, { recursive: true, force: true }));

  const uploads = [];
  const apiServer = createHttpServer((request, response) => {
    const form = Busboy({ headers: request.headers });
    const fields = {};
    form.on("field", (name, value) => { fields[name] = value; });
    form.on("file", (_name, stream) => stream.resume());
    form.on("close", () => {
      uploads.push(fields);
      response.writeHead(uploads.length === 1 ? 503 : 200, {
        "content-type": "application/json",
      });
      response.end(JSON.stringify(uploads.length === 1
        ? { detail: "temporary failure" }
        : { operation_id: fields.operation_id, status: "offer", activation_url: "/en/dashboard/servers" }));
    });
    request.pipe(form);
  });
  await new Promise((resolve) => apiServer.listen(0, "127.0.0.1", resolve));
  t.after(() => new Promise((resolve) => apiServer.close(resolve)));
  const address = apiServer.address();
  const env = childEnvironment({
    HOME: home,
    USER: os.userInfo().username,
    DEPLOYKA_API_URL: `http://127.0.0.1:${address.port}`,
    DEPLOYKA_NO_BROWSER: "1",
  });

  const first = await runCli(["deploy"], {
    cwd: project, env, input: ["y\n", "CLI retry\n"],
  });
  assert.equal(first.code, 1);
  const pending = JSON.parse(await readFile(path.join(project, ".deployka", "operation.json"), "utf8"));
  await new Promise((resolve) => setTimeout(resolve, 2100));
  const second = await runCli(["deploy"], {
    cwd: project, env, input: ["y\n", "CLI retry\n"],
  });
  assert.equal(second.code, 0, second.stderr);
  assert.equal(uploads.length, 2);
  assert.equal(uploads[0].operation_id, pending.operation_id);
  assert.equal(uploads[1].operation_id, pending.operation_id);
  assert.equal(uploads[0].archive_sha256, uploads[1].archive_sha256);
});

test("retry after a lost deploy response reuses the accepted operation", async (t) => {
  const root = await mkdtemp(path.join(os.tmpdir(), "deployka-cli-lost-response-"));
  const home = path.join(root, "home");
  const project = path.join(root, "project");
  await mkdir(project);
  await installTestCredential(t, home, "test-cli-token");
  await writeFile(path.join(project, "main.py"), "print('accepted once')");
  t.after(() => rm(root, { recursive: true, force: true }));

  const uploads = [];
  const apiServer = createHttpServer((request, response) => {
    const form = Busboy({ headers: request.headers });
    const fields = {};
    form.on("field", (name, value) => { fields[name] = value; });
    form.on("file", (_name, stream) => stream.resume());
    form.on("close", () => {
      uploads.push(fields);
      if (uploads.length === 1) {
        response.destroy();
        return;
      }
      response.writeHead(200, { "content-type": "application/json" });
      response.end(JSON.stringify({
        operation_id: fields.operation_id,
        status: "offer",
        activation_url: "/en/dashboard/servers",
      }));
    });
    request.pipe(form);
  });
  await new Promise((resolve) => apiServer.listen(0, "127.0.0.1", resolve));
  t.after(() => new Promise((resolve) => apiServer.close(resolve)));
  const address = apiServer.address();
  const env = childEnvironment({
    HOME: home,
    USER: os.userInfo().username,
    DEPLOYKA_API_URL: `http://127.0.0.1:${address.port}`,
    DEPLOYKA_NO_BROWSER: "1",
  });

  const first = await runCli(["deploy"], {
    cwd: project, env, input: ["y\n", "CLI lost response\n"],
  });
  assert.equal(first.code, 1);
  const pending = JSON.parse(
    await readFile(path.join(project, ".deployka", "operation.json"), "utf8"),
  );

  const second = await runCli(["deploy"], {
    cwd: project, env, input: ["y\n", "CLI lost response\n"],
  });
  assert.equal(second.code, 0, second.stderr);
  assert.equal(uploads.length, 2);
  assert.equal(uploads[0].operation_id, pending.operation_id);
  assert.equal(uploads[1].operation_id, pending.operation_id);
  assert.equal(uploads[1].archive_sha256, pending.archive_sha256);
});

test("status reports the pending deploy before the existing project's old state", async (t) => {
  const root = await mkdtemp(path.join(os.tmpdir(), "deployka-cli-status-"));
  const home = path.join(root, "home");
  const project = path.join(root, "project");
  const metadata = path.join(project, ".deployka");
  await mkdir(metadata, { recursive: true, mode: 0o700 });
  await installTestCredential(t, home, "test-cli-token");
  t.after(() => rm(root, { recursive: true, force: true }));
  const operationId = "11223344-1122-4122-8122-112233445566";
  const requests = [];
  const apiServer = createHttpServer((request, response) => {
    requests.push(request.url);
    response.writeHead(200, { "content-type": "application/json" });
    response.end(JSON.stringify(request.url.endsWith(`/operations/${operationId}`)
      ? { operation_id: operationId, project_id: projectId, status: "failed" }
      : { id: projectId, name: "Old project", status: "running" }));
  });
  await new Promise((resolve) => apiServer.listen(0, "127.0.0.1", resolve));
  t.after(() => new Promise((resolve) => apiServer.close(resolve)));
  const address = apiServer.address();
  const apiUrl = `http://127.0.0.1:${address.port}`;
  await writeFile(path.join(metadata, "project.json"), JSON.stringify({ project_id: projectId, api_url: apiUrl }));
  await writeFile(path.join(metadata, "operation.json"), JSON.stringify({ operation_id: operationId }));

  const result = await runCli(["status"], {
    cwd: project,
    env: childEnvironment({ HOME: home, DEPLOYKA_API_URL: apiUrl }),
  });
  assert.equal(result.code, 0, result.stderr);
  assert.match(result.stdout, /failed/);
  assert.deepEqual(requests, [`/api/cli/v1/operations/${operationId}`]);
  await assert.rejects(readFile(path.join(metadata, "operation.json"), "utf8"), { code: "ENOENT" });
});

test("status preserves a missing operation ID instead of risking a duplicate deploy", async (t) => {
  const root = await mkdtemp(path.join(os.tmpdir(), "deployka-cli-missing-op-"));
  const home = path.join(root, "home");
  const project = path.join(root, "project");
  const metadata = path.join(project, ".deployka");
  await mkdir(metadata, { recursive: true, mode: 0o700 });
  await installTestCredential(t, home, "test-cli-token");
  t.after(() => rm(root, { recursive: true, force: true }));
  const operationId = "11223344-1122-4122-8122-112233445566";
  const requests = [];
  const apiServer = createHttpServer((request, response) => {
    requests.push(request.url);
    const missing = request.url.endsWith(`/operations/${operationId}`);
    response.writeHead(missing ? 404 : 200, { "content-type": "application/json" });
    response.end(JSON.stringify(missing
      ? { detail: "Deploy operation not found." }
      : { id: projectId, name: "Linked project", status: "running" }));
  });
  await new Promise((resolve) => apiServer.listen(0, "127.0.0.1", resolve));
  t.after(() => new Promise((resolve) => apiServer.close(resolve)));
  const address = apiServer.address();
  const apiUrl = `http://127.0.0.1:${address.port}`;
  await writeFile(path.join(metadata, "project.json"), JSON.stringify({ project_id: projectId, api_url: apiUrl }));
  await writeFile(path.join(metadata, "operation.json"), JSON.stringify({ operation_id: operationId }));

  const result = await runCli(["status"], {
    cwd: project,
    env: childEnvironment({ HOME: home, DEPLOYKA_API_URL: apiUrl }),
  });
  assert.notEqual(result.code, 0);
  assert.match(result.stderr, /not visible yet/);
  assert.deepEqual(requests, [`/api/cli/v1/operations/${operationId}`]);
  assert.deepEqual(JSON.parse(await readFile(path.join(metadata, "operation.json"), "utf8")), { operation_id: operationId });
});

test("status clears a terminal preflight failure so corrected source can be retried", async (t) => {
  const root = await mkdtemp(path.join(os.tmpdir(), "deployka-cli-preflight-retry-"));
  const home = path.join(root, "home");
  const project = path.join(root, "project");
  const metadata = path.join(project, ".deployka");
  await mkdir(metadata, { recursive: true, mode: 0o700 });
  await installTestCredential(t, home, "test-cli-token");
  await writeFile(path.join(project, "main.py"), "print('broken source')");
  t.after(() => rm(root, { recursive: true, force: true }));
  const operationId = "11223344-1122-4122-8122-112233445566";
  const uploads = [];
  const apiServer = createHttpServer((request, response) => {
    const send = (status, body) => {
      response.writeHead(status, { "content-type": "application/json" });
      response.end(JSON.stringify(body));
    };
    if (request.method === "GET" && request.url === `/api/cli/v1/operations/${operationId}`) {
      send(200, { operation_id: operationId, draft_id: "failed-draft", status: "needs_attention", error: "Preflight failed." });
      return;
    }
    if (request.method === "POST" && request.url === "/api/cli/v1/deploy") {
      const form = Busboy({ headers: request.headers });
      const fields = {};
      form.on("field", (name, value) => { fields[name] = value; });
      form.on("file", (_name, stream) => stream.resume());
      form.on("close", () => {
        uploads.push(fields);
        send(200, { operation_id: fields.operation_id, status: "offer", activation_url: "/en/dashboard/servers" });
      });
      request.pipe(form);
      return;
    }
    send(404, { detail: "unknown mock route" });
  });
  await new Promise((resolve) => apiServer.listen(0, "127.0.0.1", resolve));
  t.after(() => new Promise((resolve) => apiServer.close(resolve)));
  const address = apiServer.address();
  const apiUrl = `http://127.0.0.1:${address.port}`;
  await writeFile(path.join(metadata, "operation.json"), JSON.stringify({
    operation_id: operationId,
    archive_sha256: "a".repeat(64),
    env_sha256: "b".repeat(64),
  }));

  const status = await runCli(["status"], {
    cwd: project,
    env: childEnvironment({ HOME: home, DEPLOYKA_API_URL: apiUrl }),
  });
  assert.equal(status.code, 0, status.stderr);
  assert.match(status.stdout, /needs_attention/);
  await assert.rejects(readFile(path.join(metadata, "operation.json"), "utf8"), { code: "ENOENT" });

  await writeFile(path.join(project, "main.py"), "print('fixed source')");
  const retry = await runCli(["deploy"], {
    cwd: project,
    env: childEnvironment({ HOME: home, DEPLOYKA_API_URL: apiUrl, DEPLOYKA_NO_BROWSER: "1" }),
    input: ["y\n", "Corrected CLI project\n"],
  });
  assert.equal(retry.code, 0, retry.stderr);
  assert.equal(uploads.length, 1);
  assert.notEqual(uploads[0].operation_id, operationId);
});

test("CLI without a command prints usage and does not access credentials", async () => {
  const result = await runCli([], {
    cwd: os.tmpdir(),
    env: childEnvironment(),
  });
  assert.equal(result.code, 0, result.stderr);
  assert.match(result.stdout, /Usage: npx deployka/);
});

test("CLI help flags print command details and exit successfully without credentials", async () => {
  for (const flag of ["--help", "-h"]) {
    const result = await runCli([flag], {
      cwd: os.tmpdir(),
      env: childEnvironment(),
    });
    assert.equal(result.code, 0, result.stderr);
    assert.match(result.stdout, /Usage: npx deployka <command>/);
    assert.match(result.stdout, /deploy  Create or update/);
    assert.match(result.stdout, /logout  Revoke this CLI device token/);
  }
});

test("CLI prints its installed version without reading credentials", async () => {
  const result = await runCli(["--version"], {
    cwd: os.tmpdir(),
    env: childEnvironment(),
  });
  assert.equal(result.code, 0, result.stderr);
  assert.match(result.stdout, /^deployka \d+\.\d+\.\d+/);
});

test("CLI unknown command prints help and exits with usage error", async () => {
  const result = await runCli(["unknown-command"], {
    cwd: os.tmpdir(),
    env: childEnvironment(),
  });
  assert.equal(result.code, 2);
  assert.match(result.stdout, /Usage: npx deployka/);
});

test("deploy displays every archive path before a declined upload", async (t) => {
  const root = await mkdtemp(path.join(os.tmpdir(), "deployka-cli-review-"));
  const home = path.join(root, "home");
  const project = path.join(root, "project");
  await mkdir(project);
  await installTestCredential(t, home, "test-cli-token");
  for (let i = 0; i < 40; i++) {
    await writeFile(path.join(project, `file-${String(i).padStart(2, "0")}.txt`), "fixture");
  }
  t.after(() => rm(root, { recursive: true, force: true }));
  const result = await runCli(["deploy"], {
    cwd: project,
    env: childEnvironment({ HOME: home, USER: os.userInfo().username }),
    input: "n\n",
  });
  assert.equal(result.code, 0, result.stderr);
  for (let i = 0; i < 40; i++) assert.match(result.stdout, new RegExp(`file-${String(i).padStart(2, "0")}\\.txt`));
  assert.match(result.stdout, /filtering cannot detect all secrets/);
});

test("deploy with closed stdin fails clearly before creating an operation or contacting the API", async (t) => {
  const root = await mkdtemp(path.join(os.tmpdir(), "deployka-cli-no-input-"));
  const home = path.join(root, "home");
  const project = path.join(root, "project");
  await mkdir(project);
  await installTestCredential(t, home, "test-cli-token");
  await writeFile(path.join(project, "main.py"), "print('safe')");
  t.after(() => rm(root, { recursive: true, force: true }));

  let apiRequests = 0;
  const apiServer = createHttpServer((_request, response) => {
    apiRequests += 1;
    response.writeHead(404, { "content-type": "application/json" });
    response.end(JSON.stringify({ detail: "unexpected request" }));
  });
  await new Promise((resolve) => apiServer.listen(0, "127.0.0.1", resolve));
  t.after(() => new Promise((resolve) => apiServer.close(resolve)));
  const address = apiServer.address();

  const result = await runCli(["deploy"], {
    cwd: project,
    env: childEnvironment({
      HOME: home,
      USER: os.userInfo().username,
      DEPLOYKA_API_URL: `http://127.0.0.1:${address.port}`,
    }),
  });
  assert.equal(result.code, 1);
  assert.match(result.stderr, /Input ended before confirmation/);
  assert.equal(apiRequests, 0);
  await assert.rejects(
    readFile(path.join(project, ".deployka", "operation.json"), "utf8"),
    { code: "ENOENT" },
  );
});

test("login with closed stdin cancels local token-file fallback without saving", async (t) => {
  const root = await mkdtemp(path.join(os.tmpdir(), "deployka-cli-login-no-input-"));
  const home = path.join(root, "home");
  await mkdir(home);
  t.after(() => rm(root, { recursive: true, force: true }));

  const apiServer = createHttpServer((request, response) => {
    const send = (body) => {
      response.writeHead(200, { "content-type": "application/json" });
      response.end(JSON.stringify(body));
    };
    if (request.url === "/api/cli/v1/device-code") {
      send({
        device_code: "device_code_for_cli_login_no_input_123456789",
        user_code: "ABCD-EFGH",
        verification_uri: "/en/dashboard/settings?cli_authorize=1",
        expires_in: 10,
        interval: 1,
      });
    } else if (request.url === "/api/cli/v1/device-token") {
      send({ status: "authorized", access_token: "dk_cli_no_input_test" });
    } else {
      send({ name: "CLI Test Account" });
    }
  });
  await new Promise((resolve) => apiServer.listen(0, "127.0.0.1", resolve));
  t.after(() => new Promise((resolve) => apiServer.close(resolve)));
  const address = apiServer.address();
  const loader = fileURLToPath(
    new URL("../test-support/disable-keytar-loader.js", import.meta.url),
  );

  const result = await runCli(["login"], {
    cwd: root,
    env: childEnvironment({
      HOME: home,
      USERPROFILE: home,
      USER: os.userInfo().username,
      DEPLOYKA_API_URL: `http://127.0.0.1:${address.port}`,
      DEPLOYKA_NO_BROWSER: "1",
      NODE_OPTIONS: `--experimental-loader=${pathToFileURL(loader).href}`,
    }),
  });
  assert.equal(result.code, 1);
  assert.match(result.stderr, /Login cancelled; no token was saved/);
  await assert.rejects(
    readFile(path.join(home, ".config", "deployka", "token"), "utf8"),
    { code: "ENOENT" },
  );
});

test(
  "CLI refuses a symlinked project metadata directory",
  { skip: process.platform === "win32" },
  async (t) => {
    const root = await mkdtemp(path.join(os.tmpdir(), "deployka-cli-link-"));
    const home = path.join(root, "home");
    const project = path.join(root, "project");
    const outside = path.join(root, "outside");
    await mkdir(project);
    await mkdir(outside);
    await installTestCredential(t, home, "test-cli-token");
    await writeFile(path.join(project, "main.py"), "print('safe')");
    const sentinel = path.join(outside, "project.json");
    await writeFile(sentinel, '{"preserve":true}\n');
    await symlink(outside, path.join(project, ".deployka"), "dir");
    t.after(() => rm(root, { recursive: true, force: true }));

    const result = await runCli(["deploy"], {
      cwd: project,
      env: childEnvironment({ HOME: home }),
    });
    assert.equal(result.code, 1);
    assert.match(result.stderr, /\.deployka must be a real directory/);
    assert.equal(await readFile(sentinel, "utf8"), '{"preserve":true}\n');
  },
);

test(
  "CLI refuses a symlinked pending-operation file",
  { skip: process.platform === "win32" },
  async (t) => {
    const root = await mkdtemp(path.join(os.tmpdir(), "deployka-cli-op-link-"));
    const home = path.join(root, "home");
    const project = path.join(root, "project");
    const metadata = path.join(project, ".deployka");
    await mkdir(metadata, { recursive: true, mode: 0o700 });
    await installTestCredential(t, home, "test-cli-token");
    await writeFile(path.join(project, "main.py"), "print('safe')");
    const sentinel = path.join(root, "operation.json");
    const sentinelText = '{"operation_id":"external-file"}\n';
    await writeFile(sentinel, sentinelText);
    await symlink(sentinel, path.join(metadata, "operation.json"), "file");
    t.after(() => rm(root, { recursive: true, force: true }));

    let apiRequests = 0;
    const apiServer = createHttpServer((_request, response) => {
      apiRequests += 1;
      response.writeHead(404, { "content-type": "application/json" });
      response.end(JSON.stringify({ detail: "unexpected test request" }));
    });
    await new Promise((resolve) => apiServer.listen(0, "127.0.0.1", resolve));
    t.after(() => new Promise((resolve) => apiServer.close(resolve)));
    const address = apiServer.address();

    const result = await runCli(["deploy"], {
      cwd: project,
      env: childEnvironment({
        HOME: home,
        USER: os.userInfo().username,
        DEPLOYKA_API_URL: `http://127.0.0.1:${address.port}`,
      }),
      input: ["y\n", "safe project\n"],
    });
    assert.equal(result.code, 1);
    assert.match(result.stderr, /operation\.json must be a regular file/);
    assert.equal(apiRequests, 0);
    assert.equal(await readFile(sentinel, "utf8"), sentinelText);
  },
);

test(
  "CLI rejects a credential file over the fixed size cap before network access",
  { skip: process.platform === "win32" },
  async (t) => {
    const root = await mkdtemp(path.join(os.tmpdir(), "deployka-cli-large-token-"));
    const home = path.join(root, "home");
    const project = path.join(root, "project");
    const tokenDir = path.join(home, ".config", "deployka");
    await mkdir(project);
    await mkdir(tokenDir, { recursive: true, mode: 0o700 });
    await writeFile(path.join(project, "main.py"), "print('safe')");
    const tokenFile = path.join(tokenDir, "token");
    await writeFile(tokenFile, "x", { mode: 0o600 });
    await truncate(tokenFile, 8193);
    t.after(() => rm(root, { recursive: true, force: true }));

    const loader = new URL("../test-support/disable-keytar-loader.js", import.meta.url);
    const result = await runCli(["deploy"], {
      cwd: project,
      env: childEnvironment({
        HOME: home,
        NODE_OPTIONS: `--experimental-loader=${loader.href}`,
        DEPLOYKA_API_URL: "http://127.0.0.1:1",
      }),
    });
    assert.notEqual(result.code, 0);
    assert.match(result.stderr, /Token file exceeds the 8 KiB size limit/);
  },
);

test(
  "CLI rejects oversized local project metadata before parsing it",
  { skip: process.platform === "win32" },
  async (t) => {
    const root = await mkdtemp(path.join(os.tmpdir(), "deployka-cli-large-metadata-"));
    const home = path.join(root, "home");
    const project = path.join(root, "project");
    const metadata = path.join(project, ".deployka");
    const tokenDir = path.join(home, ".config", "deployka");
    await mkdir(metadata, { recursive: true, mode: 0o700 });
    await mkdir(tokenDir, { recursive: true, mode: 0o700 });
    await writeFile(path.join(tokenDir, "token"), "approved-token\n", { mode: 0o600 });
    const projectFile = path.join(metadata, "project.json");
    await writeFile(projectFile, "{}", { mode: 0o600 });
    await truncate(projectFile, 16 * 1024 + 1);
    t.after(() => rm(root, { recursive: true, force: true }));

    const loader = new URL("../test-support/disable-keytar-loader.js", import.meta.url);
    const result = await runCli(["status"], {
      cwd: project,
      env: childEnvironment({
        HOME: home,
        NODE_OPTIONS: `--experimental-loader=${loader.href}`,
        DEPLOYKA_API_URL: "http://127.0.0.1:1",
      }),
    });
    assert.notEqual(result.code, 0);
    assert.match(result.stderr, /project\.json exceeds the local metadata size limit/);
  },
);

test(
  "logout does not remove a token reached through a symlinked credential directory",
  { skip: process.platform === "win32" },
  async (t) => {
    const root = await mkdtemp(path.join(os.tmpdir(), "deployka-cli-logout-link-"));
    const home = path.join(root, "home");
    const config = path.join(home, ".config");
    const outside = path.join(root, "outside");
    await mkdir(config, { recursive: true, mode: 0o700 });
    await mkdir(outside);
    const sentinel = path.join(outside, "token");
    await writeFile(sentinel, "do-not-delete\n");
    await symlink(outside, path.join(config, "deployka"), "dir");
    t.after(() => rm(root, { recursive: true, force: true }));

    let revoked = false;
    const apiServer = createHttpServer((request, response) => {
      assert.equal(request.method, "POST");
      assert.equal(request.url, "/api/cli/v1/logout");
      assert.equal(request.headers.authorization, "Bearer test-cli-token");
      revoked = true;
      response.writeHead(200, { "content-type": "application/json" });
      response.end("{}");
    });
    await new Promise((resolve) => apiServer.listen(0, "127.0.0.1", resolve));
    t.after(() => new Promise((resolve) => apiServer.close(resolve)));

    const loader = new URL("../test-support/mock-keytar-loader.js", import.meta.url);
    const result = await runCli(["logout"], {
      cwd: root,
      env: childEnvironment({
        HOME: home,
        NODE_OPTIONS: `--experimental-loader=${loader.href}`,
        DEPLOYKA_API_URL: `http://127.0.0.1:${apiServer.address().port}`,
      }),
    });
    assert.equal(revoked, true);
    assert.notEqual(result.code, 0);
    assert.match(result.stderr, /Credential directory is not owned by this user or is a symlink/);
    assert.equal(await readFile(sentinel, "utf8"), "do-not-delete\n");
  },
);

test(
  "CLI stops scanning as soon as a project exceeds 300 files",
  { skip: process.platform === "win32" },
  async (t) => {
    const root = await mkdtemp(path.join(os.tmpdir(), "deployka-cli-many-files-"));
    const home = path.join(root, "home");
    const project = path.join(root, "project");
    const tokenDir = path.join(home, ".config", "deployka");
    await mkdir(project);
    await mkdir(tokenDir, { recursive: true, mode: 0o700 });
    await writeFile(path.join(tokenDir, "token"), "approved-token\n", { mode: 0o600 });
    for (let index = 0; index <= 300; index++) {
      await writeFile(path.join(project, `file-${String(index).padStart(3, "0")}.txt`), "x");
    }
    t.after(() => rm(root, { recursive: true, force: true }));

    const loader = new URL("../test-support/disable-keytar-loader.js", import.meta.url);
    const result = await runCli(["deploy"], {
      cwd: project,
      env: childEnvironment({
        HOME: home,
        NODE_OPTIONS: `--experimental-loader=${loader.href}`,
        DEPLOYKA_API_URL: "http://127.0.0.1:1",
      }),
    });
    assert.notEqual(result.code, 0);
    assert.match(result.stderr, /more than 300 deployable files/);
    assert.doesNotMatch(result.stdout, /Upload these source files/);
  },
);

test(
  "CLI caps total visited project directories, not only the pending stack",
  { skip: process.platform === "win32" },
  async (t) => {
    const root = await mkdtemp(path.join(os.tmpdir(), "deployka-cli-many-dirs-"));
    const home = path.join(root, "home");
    const project = path.join(root, "project");
    const tokenDir = path.join(home, ".config", "deployka");
    await mkdir(project);
    await mkdir(tokenDir, { recursive: true, mode: 0o700 });
    await writeFile(path.join(tokenDir, "token"), "approved-token\n", { mode: 0o600 });
    for (let parent = 0; parent < 1024; parent += 1) {
      const parentDir = path.join(project, `parent-${parent}`);
      await mkdir(parentDir);
      for (let child = 0; child < 4; child += 1) {
        await mkdir(path.join(parentDir, `child-${child}`));
      }
    }
    t.after(() => rm(root, { recursive: true, force: true }));

    const loader = new URL("../test-support/disable-keytar-loader.js", import.meta.url);
    const result = await runCli(["deploy"], {
      cwd: project,
      env: childEnvironment({
        HOME: home,
        NODE_OPTIONS: `--experimental-loader=${loader.href}`,
        DEPLOYKA_API_URL: "http://127.0.0.1:1",
      }),
    });
    assert.notEqual(result.code, 0);
    assert.match(result.stderr, /too many directories to scan safely/);
    assert.doesNotMatch(result.stdout, /Upload these source files/);
  },
);

test("CLI refuses API redirects so its bearer token cannot be forwarded", async (t) => {
  const root = await mkdtemp(path.join(os.tmpdir(), "deployka-cli-redirect-"));
  const home = path.join(root, "home");
  const project = path.join(root, "project");
  const metadata = path.join(project, ".deployka");
  await mkdir(metadata, { recursive: true, mode: 0o700 });
  await installTestCredential(t, home, "test-cli-token");
  t.after(() => rm(root, { recursive: true, force: true }));

  let redirectedRequests = 0;
  const target = createHttpServer((_request, response) => {
    redirectedRequests += 1;
    response.writeHead(200, { "content-type": "application/json" });
    response.end("{}");
  });
  await new Promise((resolve) => target.listen(0, "127.0.0.1", resolve));
  t.after(() => new Promise((resolve) => target.close(resolve)));
  const targetAddress = target.address();

  let sourceRequests = 0;
  const source = createHttpServer((_request, response) => {
    sourceRequests += 1;
    response.writeHead(302, {
      location: `http://127.0.0.1:${targetAddress.port}/collect`,
    });
    response.end();
  });
  await new Promise((resolve) => source.listen(0, "127.0.0.1", resolve));
  t.after(() => new Promise((resolve) => source.close(resolve)));
  const sourceAddress = source.address();
  await writeFile(
    path.join(metadata, "project.json"),
    `${JSON.stringify({
      project_id: projectId,
      api_url: `http://127.0.0.1:${sourceAddress.port}`,
    })}\n`,
    { mode: 0o600 },
  );

  const result = await runCli(["status"], {
    cwd: project,
    env: childEnvironment({
      HOME: home,
      DEPLOYKA_API_URL: `http://127.0.0.1:${sourceAddress.port}`,
    }),
  });
  assert.equal(result.code, 1);
  assert.equal(sourceRequests, 1);
  assert.equal(redirectedRequests, 0);
});

test("login completes the browser device flow and saves only the approved token", async (t) => {
  const root = await mkdtemp(path.join(os.tmpdir(), "deployka-cli-login-"));
  const home = path.join(root, "home");
  await mkdir(home);
  t.after(() => rm(root, { recursive: true, force: true }));

  const loginToken = "dk_cli_e2e_only_token";
  let polls = 0;
  const apiServer = createHttpServer((request, response) => {
    const send = (status, body) => {
      response.writeHead(status, { "content-type": "application/json" });
      response.end(JSON.stringify(body));
    };
    if (
      request.method === "POST" &&
      request.url === "/api/cli/v1/device-code"
    ) {
      assert.equal(request.headers["x-deployka-client-name"], "Deployka CLI");
      assert.ok(request.headers["x-deployka-platform"]);
      send(200, {
        device_code: "device_code_for_cli_login_test_1234567890",
        user_code: "ABCD-EFGH",
        verification_uri: "/en/dashboard/settings?cli_authorize=1",
        expires_in: 15,
        interval: 1,
      });
      return;
    }
    if (
      request.method === "POST" &&
      request.url === "/api/cli/v1/device-token"
    ) {
      polls += 1;
      send(
        200,
        polls === 1
          ? { status: "authorization_pending", interval: 1 }
          : { status: "authorized", access_token: loginToken },
      );
      return;
    }
    if (request.method === "GET" && request.url === "/api/cli/v1/me") {
      assert.equal(request.headers.authorization, `Bearer ${loginToken}`);
      send(200, { name: "CLI Test Account" });
      return;
    }
    send(404, { detail: "unknown mock route" });
  });
  await new Promise((resolve) => apiServer.listen(0, "127.0.0.1", resolve));
  t.after(() => new Promise((resolve) => apiServer.close(resolve)));
  const address = apiServer.address();
  const loader = fileURLToPath(
    new URL("../test-support/disable-keytar-loader.js", import.meta.url),
  );

  const result = await runCli(["login"], {
    cwd: root,
    env: childEnvironment({
      HOME: home,
      USERPROFILE: home,
      USER: os.userInfo().username,
      DEPLOYKA_API_URL: `http://127.0.0.1:${address.port}`,
      DEPLOYKA_NO_BROWSER: "1",
      NODE_OPTIONS: `--experimental-loader=${pathToFileURL(loader).href}`,
    }),
    input: { "System credential storage is unavailable.": "y\n" },
  });

  assert.equal(result.code, 0, result.stderr);
  assert.match(result.stdout, /ABCD-EFGH/);
  assert.match(result.stdout, /Logged in as CLI Test Account/);
  assert.doesNotMatch(result.stdout, new RegExp(loginToken));
  assert.equal(polls, 2);
  const tokenFile = path.join(home, ".config", "deployka", "token");
  assert.equal((await readFile(tokenFile, "utf8")).trim(), loginToken);
  if (process.platform !== "win32") {
    const { stat } = await import("node:fs/promises");
    const { mode } = await stat(tokenFile);
    assert.equal(mode & 0o777, 0o600);
  }
});
