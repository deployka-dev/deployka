export const CLIENT_VERSION = "0.2.3";
export const SUPPORTED_API_VERSION = "1";
export const CLIENT_VERSION_HEADER = "X-Deployka-Client-Version";
export const API_VERSION_HEADER = "X-Deployka-CLI-API";

export class IncompatibleApiError extends Error {
  constructor(message) {
    super(message);
    this.name = "IncompatibleApiError";
    this.status = 426;
  }
}

export function assertApiCompatible(headers) {
  const version = headers?.get?.(API_VERSION_HEADER);
  if (!version) return;
  if (version !== SUPPORTED_API_VERSION) {
    throw new IncompatibleApiError(
      `Deployka API version ${version} is not supported by this MCP server (${CLIENT_VERSION}). Update with \`npx deployka-mcp\` and retry.`,
    );
  }
}
