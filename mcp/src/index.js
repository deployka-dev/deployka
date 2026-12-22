#!/usr/bin/env node

import {
  McpServer,
  acceptedContent,
  inputRequired,
  inputResponse,
} from "@modelcontextprotocol/server";
import { serveStdio } from "@modelcontextprotocol/server/stdio";
import * as z from "zod/v4";
import {
  CLIENT_VERSION,
  createApiClient,
  createPreparationStore,
  encodeArchiveForm,
  listProjectFiles,
  prepareArchive,
  readCliToken,
  resolveApiUrl,
  safeOperationId,
  safeProjectId,
  safeProjectName,
  verifyPreparedFiles,
} from "./core.js";
import { createPendingStore } from "./pending.js";
import { safeTerminalMultiline } from "./terminal-text.js";

const preparations = createPreparationStore();
const pending = createPendingStore();
let preparationInProgress = false;
const confirmationSchema = z.object({
  confirm_upload: z.boolean().meta({ title: "Upload these source files" }),
});

function textResult(value) {
  const text =
    typeof value === "string" ? value : JSON.stringify(value, null, 2);
  return {
    content: [{ type: "text", text: safeTerminalMultiline(text).slice(0, 4000) }],
  };
}

function errorResult(error) {
  const message =
    error instanceof Error ? error.message : "Unexpected Deployka MCP error.";
  return {
    content: [{ type: "text", text: safeTerminalMultiline(message).slice(0, 4000) }],
    isError: true,
  };
}

async function api() {
  const token = await readCliToken();
  return createApiClient({ token });
}

function createServer() {
  const server = new McpServer({ name: "deployka", version: CLIENT_VERSION });

  server.registerTool(
    "inspect_project",
    {
      description:
        "List deployable files in the current workspace. Does not read file contents or environment files.",
      inputSchema: z.object({}),
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    async () => {
      try {
        const { files } = await listProjectFiles(process.cwd());
        return textResult({
          root: process.cwd(),
          file_count: files.length,
          files: files.slice(0, 200),
          omitted_from_list: Math.max(0, files.length - 200),
          note: "File contents, .env files, credentials, dependencies, build outputs, and symlinks were not read or included.",
        });
      } catch (error) {
        return errorResult(error);
      }
    },
  );

  server.registerTool(
    "prepare_deploy",
    {
      description:
        "Prepare a local source archive for Deployka. No upload, payment, ENV access, or deployment occurs in this step.",
      inputSchema: z.object({
        project_id: z
          .string()
          .optional()
          .describe(
            "Existing Deployka project ID to update; omit for a new project.",
          ),
        project_name: z
          .string()
          .optional()
          .describe(
            "Required for a new project; ignored for an existing project.",
          ),
      }),
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    async ({ project_id: projectId, project_name: projectName }) => {
      try {
        await pending.assertClear();
        if (projectId) {
          projectId = safeProjectId(projectId);
          const request = await api();
          await request(
            `/api/cli/v1/projects/${encodeURIComponent(projectId)}`,
          );
        } else {
          projectName = safeProjectName(projectName || "");
        }
        if (preparationInProgress)
          throw new Error(
            "Another source preparation is already running. Retry when it finishes.",
          );
        preparationInProgress = true;
        preparations.clear();
        try {
          const preparation = await prepareArchive(process.cwd());
          preparations.put({
            ...preparation,
            project_id: projectId || null,
            project_name: projectName || null,
          });
          const result = {
            preparation_id: preparation.preparation_id,
            target: projectId
              ? { project_id: projectId }
              : { project_name: projectName },
            archive_size_bytes: preparation.archive.length,
            archive_sha256: preparation.archive_sha256,
            files: preparation.files,
            expires_in_seconds: 600,
            note: "Nothing has been uploaded or deployed. Run deploy_project to review an explicit upload confirmation.",
          };
          return textResult(result);
        } finally {
          preparationInProgress = false;
        }
      } catch (error) {
        return errorResult(error);
      }
    },
  );

  server.registerTool(
    "deploy_project",
    {
      description:
        "Upload a reviewed preparation to Deployka after explicit client-side MCP confirmation. Uses the account CLI API and never starts payment.",
      inputSchema: z.object({ preparation_id: z.string().uuid() }),
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        openWorldHint: true,
      },
    },
    async ({ preparation_id: preparationId }, ctx) => {
      try {
        const preparation = preparations.get(preparationId);
        const response = inputResponse(
          ctx.mcpReq.inputResponses,
          "confirm_upload",
        );
        if (response.kind === "elicit" && response.action !== "accept") {
          return {
            ...errorResult(
              new Error("Upload cancelled; no source files were sent."),
            ),
            isError: true,
          };
        }
        const accepted = acceptedContent(
          ctx.mcpReq.inputResponses,
          "confirm_upload",
          confirmationSchema,
        );
        if (accepted?.confirm_upload !== true) {
          const target = preparation.project_id
            ? `update project ${preparation.project_id}`
            : `create project “${preparation.project_name}”`;
          const fileSummary = `${preparation.files.length} files, ${(preparation.archive.length / 1024 / 1024).toFixed(2)} MB, SHA-256 ${preparation.archive_sha256}`;
          const fileList = preparation.files.map((file) => JSON.stringify(file)).join("\n");
          return inputRequired({
            inputRequests: {
              confirm_upload: inputRequired.elicit({
                message: `Upload ${fileSummary} from the current workspace to ${target}? Review every path below; filename filtering cannot detect all secrets.\n${fileList}\nDeployka will use the normal Free/queue/Nano flow; this MCP action cannot pay or start checkout.`,
                requestedSchema: confirmationSchema,
              }),
            },
          });
        }

        await verifyPreparedFiles(preparation);
        const request = await api();
        const { route, form } = encodeArchiveForm({
          preparation,
          projectName: preparation.project_name,
          projectId: preparation.project_id,
        });
        await pending.begin(preparation.operation_id);
        let result;
        try {
          result = await request(route, { method: "POST", body: form });
        } catch (error) {
          if (error?.status >= 400 && error.status < 500) {
            try {
              const status = await request(
                `/api/cli/v1/operations/${encodeURIComponent(preparation.operation_id)}`,
              );
              throw new Error(
                `Deployka returned ${error.status}, but the operation exists with status ${status.status}. Check get_status with operation_id ${preparation.operation_id} before another upload.`,
              );
            } catch (statusError) {
              if (statusError?.status === 404) {
                await pending.resolve(preparation.operation_id);
                throw error;
              }
              if (statusError.message.startsWith("Deployka returned "))
                throw statusError;
              throw new Error(
                `Upload was rejected with ${error.status}, but its operation status could not be confirmed. Check get_status with operation_id ${preparation.operation_id} before another upload.`,
              );
            }
          }
          throw new Error(`Upload outcome is unknown. Check get_status with operation_id ${preparation.operation_id} before another upload.`);
        }
        const safeResult = { ...result };
        if (result.activation_url) {
          const apiOrigin = resolveApiUrl();
          const activation = new URL(result.activation_url, apiOrigin);
          if (activation.origin !== apiOrigin)
            throw new Error(
              "Deployka returned an unexpected activation URL; upload may have been accepted. Check operation status before retrying.",
            );
          safeResult.activation_url = activation.href;
        }
        safeResult.note =
          `The normal Deployka workflow is handling Free/queue or a Nano offer. No payment was initiated by MCP. If preflight reports a missing ENV value, add it in the project settings in the Deployka dashboard, then prepare again. Check get_status with operation_id ${preparation.operation_id} before another upload.`;
        safeResult.operation_id = preparation.operation_id;
        preparations.clear();
        return textResult(safeResult);
      } catch (error) {
        return errorResult(error);
      }
    },
  );

  server.registerTool(
    "get_status",
    {
      description:
        "Get status for one of your Deployka projects or a known CLI deploy operation.",
      inputSchema: z.object({
        project_id: z.string().optional(),
        operation_id: z.string().optional(),
      }),
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    async ({ project_id: projectId, operation_id: operationId }) => {
      try {
        if (Boolean(projectId) === Boolean(operationId))
          throw new Error("Provide exactly one of project_id or operation_id.");
        const request = await api();
        const route = projectId
          ? `/api/cli/v1/projects/${encodeURIComponent(safeProjectId(projectId))}`
          : `/api/cli/v1/operations/${encodeURIComponent(safeOperationId(operationId))}`;
        const result = await request(route);
        if (operationId && result.operation_id === operationId &&
            ["running", "stopped", "failed", "expired", "cancelled", "needs_attention"].includes(result.status)) {
          await pending.resolve(operationId);
        }
        return textResult(result);
      } catch (error) {
        if (operationId && error?.status === 404) {
          return textResult({
            operation_id: operationId,
            status: "unknown",
            message: "The operation is not visible yet. Keep this operation ID and check again. If the same MCP process still has the confirmed preparation, retry deploy_project with that same preparation ID; do not prepare a new deployment. If the MCP process restarted, contact Deployka support with this operation ID.",
          });
        }
        return errorResult(error);
      }
    },
  );

  server.registerTool(
    "get_logs",
    {
      description:
        "Read sanitized runtime logs for one of your Deployka projects.",
      inputSchema: z.object({ project_id: z.string() }),
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    async ({ project_id: projectId }) => {
      try {
        const request = await api();
        return textResult(
          await request(
            `/api/cli/v1/projects/${encodeURIComponent(safeProjectId(projectId))}/logs`,
          ),
        );
      } catch (error) {
        return errorResult(error);
      }
    },
  );

  return server;
}

serveStdio(createServer, {
  onerror: (error) =>
    console.error("Deployka MCP:", safeTerminalMultiline(error.message)),
});
