import assert from "node:assert/strict";
import { mkdtemp, mkdir, readdir, readFile, rm, stat, writeFile } from "node:fs/promises";
import { createServer as createHttpServer } from "node:http";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";
import { Client } from "@modelcontextprotocol/client";
import { StdioClientTransport } from "@modelcontextprotocol/client/stdio";

const entrypoint = fileURLToPath(new URL("../src/index.js", import.meta.url));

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

test("stdio exposes five tools and inspect does not reveal env contents", async (t) => {
  const root = await mkdtemp(path.join(os.tmpdir(), "deployka-mcp-stdio-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  await mkdir(path.join(root, "src"));
  await writeFile(path.join(root, "src", "main.js"), "export default 1;");
  await writeFile(path.join(root, ".env"), "API_KEY=must-not-appear");

  const client = new Client({ name: "deployka-mcp-test", version: "0.0.0" });
  const transport = new StdioClientTransport({
    command: process.execPath,
    args: [entrypoint],
    cwd: root,
    stderr: "pipe",
    env: childEnvironment({ HOME: os.homedir(), USER: os.userInfo().username }),
  });
  t.after(async () => {
    await client.close().catch(() => {});
    await transport.close().catch(() => {});
  });
  await client.connect(transport);
  const tools = await client.listTools();
  assert.deepEqual(tools.tools.map((tool) => tool.name).sort(), [
    "deploy_project",
    "get_logs",
    "get_status",
    "inspect_project",
    "prepare_deploy",
  ]);
  const inspected = await client.callTool({
    name: "inspect_project",
    arguments: {},
  });
  const output =
    inspected.content.find((item) => item.type === "text")?.text || "";
  assert.match(output, /src\/main\.js/);
  assert.doesNotMatch(output, /API_KEY|must-not-appear/);
});

test("deploy requires elicitation confirmation and sends only the prepared archive", async (t) => {
  const root = await mkdtemp(path.join(os.tmpdir(), "deployka-mcp-deploy-"));
  const home = path.join(root, "home");
  const workspace = path.join(root, "workspace");
  await mkdir(workspace);
  await installTestCredential(t, home, "test-cli-token");
  await writeFile(path.join(workspace, "main.py"), 'print("deploy test")');
  for (let i = 0; i < 40; i++) await writeFile(path.join(workspace, `file-${String(i).padStart(2, "0")}.txt`), "fixture");
  t.after(() => rm(root, { recursive: true, force: true }));

  let uploadCount = 0;
  const apiServer = createHttpServer(async (request, response) => {
    uploadCount += 1;
    assert.equal(request.url, "/api/cli/v1/deploy");
    assert.equal(request.headers.authorization, "Bearer test-cli-token");
    for await (const _chunk of request) {
      /* consume multipart upload */
    }
    response.writeHead(200, { "content-type": "application/json" });
    response.end(
      JSON.stringify({
        operation_id: "00112233-4455-4677-8899-aabbccddeeff",
        status: "queued",
        activation_url: "/en/dashboard/servers",
      }),
    );
  });
  await new Promise((resolve) => apiServer.listen(0, "127.0.0.1", resolve));
  t.after(() => new Promise((resolve) => apiServer.close(resolve)));
  const address = apiServer.address();

  const client = new Client(
    {
      name: "deployka-mcp-confirmation-test",
      version: "0.0.0",
    },
    {
      capabilities: { elicitation: { form: {} } },
      versionNegotiation: { mode: { pin: "2026-07-28" } },
    },
  );
  client.setRequestHandler("elicitation/create", async (request) => {
    for (let i = 0; i < 40; i++) assert.match(request.params.message, new RegExp(`file-${String(i).padStart(2, "0")}\\.txt`));
    assert.match(request.params.message, /filtering cannot detect all secrets/);
    return { action: "accept", content: { confirm_upload: true } };
  });
  const transport = new StdioClientTransport({
    command: process.execPath,
    args: [entrypoint],
    cwd: workspace,
    stderr: "pipe",
    env: childEnvironment({
      HOME: home,
      USER: os.userInfo().username,
      DEPLOYKA_API_URL: `http://127.0.0.1:${address.port}`,
    }),
  });
  t.after(async () => {
    await client.close().catch(() => {});
    await transport.close().catch(() => {});
  });
  await client.connect(transport);
  const prepared = await client.callTool({
    name: "prepare_deploy",
    arguments: { project_name: "MCP test project" },
  });
  const preparationId = JSON.parse(prepared.content[0].text).preparation_id;
  const deployed = await client.callTool({
    name: "deploy_project",
    arguments: { preparation_id: preparationId },
  });
  assert.equal(uploadCount, 1, JSON.stringify(deployed));
  assert.match(deployed.content[0].text, /queued/);
  assert.match(deployed.content[0].text, /No payment was initiated/);
  const blocked = await client.callTool({
    name: "prepare_deploy",
    arguments: { project_name: "another project" },
  });
  assert.equal(blocked.isError, true);
  assert.match(blocked.content[0].text, /get_status/);
});

test("a definitive client error clears pending only after the API confirms no operation exists", async (t) => {
  const root = await mkdtemp(path.join(os.tmpdir(), "deployka-mcp-rejected-upload-"));
  const home = path.join(root, "home");
  const workspace = path.join(root, "workspace");
  await mkdir(workspace);
  await installTestCredential(t, home, "test-cli-token");
  await writeFile(path.join(workspace, "main.py"), 'print("deploy test")');
  t.after(() => rm(root, { recursive: true, force: true }));

  let uploadCount = 0;
  const apiServer = createHttpServer(async (request, response) => {
    if (request.method === "POST") {
      uploadCount += 1;
      for await (const _chunk of request) {
        /* consume multipart upload */
      }
      response.writeHead(413, { "content-type": "application/json" });
      response.end(JSON.stringify({ detail: "Archive is too large." }));
      return;
    }
    assert.match(request.url, /^\/api\/cli\/v1\/operations\//);
    response.writeHead(404, { "content-type": "application/json" });
    response.end(JSON.stringify({ detail: "Deploy operation not found." }));
  });
  await new Promise((resolve) => apiServer.listen(0, "127.0.0.1", resolve));
  t.after(() => new Promise((resolve) => apiServer.close(resolve)));

  const client = new Client({ name: "rejected-upload-test", version: "0.0.0" }, {
    capabilities: { elicitation: { form: {} } },
    versionNegotiation: { mode: { pin: "2026-07-28" } },
  });
  client.setRequestHandler("elicitation/create", async () => ({
    action: "accept",
    content: { confirm_upload: true },
  }));
  const transport = new StdioClientTransport({
    command: process.execPath,
    args: [entrypoint],
    cwd: workspace,
    stderr: "pipe",
    env: childEnvironment({
      HOME: home,
      USER: os.userInfo().username,
      DEPLOYKA_API_URL: `http://127.0.0.1:${apiServer.address().port}`,
    }),
  });
  t.after(async () => {
    await client.close().catch(() => {});
    await transport.close().catch(() => {});
  });
  await client.connect(transport);

  const prepared = await client.callTool({
    name: "prepare_deploy",
    arguments: { project_name: "MCP test project" },
  });
  const deployed = await client.callTool({
    name: "deploy_project",
    arguments: { preparation_id: JSON.parse(prepared.content[0].text).preparation_id },
  });
  assert.equal(deployed.isError, true);
  assert.match(deployed.content[0].text, /413/);
  assert.equal(uploadCount, 1);

  const retry = await client.callTool({
    name: "prepare_deploy",
    arguments: { project_name: "MCP retry project" },
  });
  assert.equal(retry.isError, undefined, retry.content?.[0]?.text);
});

test("declining the upload confirmation sends no source to the API", async (t) => {
  const root = await mkdtemp(path.join(os.tmpdir(), "deployka-mcp-decline-"));
  const workspace = path.join(root, "workspace");
  await mkdir(workspace);
  await writeFile(path.join(workspace, "main.py"), 'print("must not upload")');
  t.after(() => rm(root, { recursive: true, force: true }));
  let requestCount = 0;
  const apiServer = createHttpServer((_request, response) => {
    requestCount += 1;
    response.writeHead(500).end();
  });
  await new Promise((resolve) => apiServer.listen(0, "127.0.0.1", resolve));
  t.after(() => new Promise((resolve) => apiServer.close(resolve)));

  const client = new Client(
    { name: "deployka-mcp-decline-test", version: "0.0.0" },
    {
      capabilities: { elicitation: { form: {} } },
      versionNegotiation: { mode: { pin: "2026-07-28" } },
    },
  );
  client.setRequestHandler("elicitation/create", async () => ({
    action: "decline",
  }));
  const address = apiServer.address();
  const transport = new StdioClientTransport({
    command: process.execPath,
    args: [entrypoint],
    cwd: workspace,
    stderr: "pipe",
    env: childEnvironment({
      HOME: root,
      USER: os.userInfo().username,
      DEPLOYKA_API_URL: `http://127.0.0.1:${address.port}`,
    }),
  });
  t.after(async () => {
    await client.close().catch(() => {});
    await transport.close().catch(() => {});
  });
  await client.connect(transport);
  const prepared = await client.callTool({
    name: "prepare_deploy",
    arguments: { project_name: "Decline test" },
  });
  const preparationId = JSON.parse(prepared.content[0].text).preparation_id;
  const result = await client.callTool({
    name: "deploy_project",
    arguments: { preparation_id: preparationId },
  });
  assert.equal(result.isError, true);
  assert.match(result.content[0].text, /cancelled/);
  assert.equal(requestCount, 0);
});

test("lost upload response survives restart and blocks uploads until status is recovered", async (t) => {
  if (process.platform === "win32") return t.skip("private POSIX journal required");
  const root = await mkdtemp(path.join(os.tmpdir(), "deployka-mcp-restart-"));
  const home = path.join(root, "home");
  const workspace = path.join(root, "workspace");
  await mkdir(workspace);
  await installTestCredential(t, home, "private-test-token");
  await writeFile(path.join(workspace, "main.js"), "private source content");
  t.after(() => rm(root, { recursive: true, force: true }));
  let operationId;
  let uploads = 0;
  let statusAvailable = false;
  let statusValue = "queued";
  const apiServer = createHttpServer(async (request, response) => {
    if (request.method === "POST") {
      uploads++;
      const chunks = [];
      for await (const chunk of request) chunks.push(chunk);
      operationId = Buffer.concat(chunks).toString().match(/name="operation_id"\r\n\r\n([^\r]+)/)[1];
      request.socket.destroy();
    } else {
      assert.equal(request.url, `/api/cli/v1/operations/${operationId}`);
      response.writeHead(statusAvailable ? 200 : 404, { "content-type": "application/json" });
      response.end(JSON.stringify(statusAvailable ? { operation_id: operationId, status: statusValue } : { detail: "not found" }));
    }
  });
  await new Promise((resolve) => apiServer.listen(0, "127.0.0.1", resolve));
  t.after(() => new Promise((resolve) => apiServer.close(resolve)));
  const connect = async () => {
    const client = new Client({ name: "restart-test", version: "0.0.0" }, {
      capabilities: { elicitation: { form: {} } },
      versionNegotiation: { mode: { pin: "2026-07-28" } },
    });
    client.setRequestHandler("elicitation/create", async () => ({ action: "accept", content: { confirm_upload: true } }));
    const transport = new StdioClientTransport({ command: process.execPath, args: [entrypoint], cwd: workspace, stderr: "pipe", env: childEnvironment({ HOME: home, USER: os.userInfo().username, DEPLOYKA_API_URL: `http://127.0.0.1:${apiServer.address().port}` }) });
    await client.connect(transport);
    t.after(() => client.close().catch(() => {}));
    return client;
  };
  let client = await connect();
  const prepared = await client.callTool({ name: "prepare_deploy", arguments: { project_name: "private project name" } });
  const result = await client.callTool({ name: "deploy_project", arguments: { preparation_id: JSON.parse(prepared.content[0].text).preparation_id } });
  assert.equal(result.isError, true);
  assert.match(result.content[0].text, new RegExp(operationId));
  await client.close();
  const dir = path.join(home, ".config", "deployka", "mcp-pending");
  const entries = await readdir(dir);
  assert.equal(entries.length, 1);
  const record = path.join(dir, entries[0]);
  assert.deepEqual(JSON.parse(await readFile(record, "utf8")), { operation_id: operationId });
  assert.equal((await stat(record)).mode & 0o077, 0);
  client = await connect();
  const blocked = await client.callTool({ name: "prepare_deploy", arguments: { project_name: "new project" } });
  assert.equal(blocked.isError, true);
  assert.match(blocked.content[0].text, new RegExp(operationId));
  const missing = await client.callTool({ name: "get_status", arguments: { operation_id: operationId } });
  assert.equal(missing.isError, undefined);
  assert.match(missing.content[0].text, /not visible yet/);
  assert.equal((await readdir(dir)).length, 1);
  statusAvailable = true;
  const status = await client.callTool({ name: "get_status", arguments: { operation_id: operationId } });
  assert.match(status.content[0].text, /queued/);
  assert.equal((await readdir(dir)).length, 1);
  const stillBlocked = await client.callTool({ name: "prepare_deploy", arguments: { project_name: "new project" } });
  assert.equal(stillBlocked.isError, true);
  statusValue = "running";
  const finished = await client.callTool({ name: "get_status", arguments: { operation_id: operationId } });
  assert.match(finished.content[0].text, /running/);
  assert.equal((await readdir(dir)).length, 0);
  const next = await client.callTool({ name: "prepare_deploy", arguments: { project_name: "new project" } });
  assert.equal(next.isError, undefined);
  assert.equal(uploads, 1);
});
