export const CLIENT_VERSION = "0.2.1";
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
  // Servers older than the compatibility header are still on the same v1
  // payload contract; allow them so an older client does not break on rollout.
  if (!version) return;
  if (version !== SUPPORTED_API_VERSION) {
    throw new IncompatibleApiError(
      `Deployka API version ${version} is not supported by this CLI (${CLIENT_VERSION}). Update with \`npx deployka\` and retry.`,
    );
  }
}

export function assertCliRoute(pathname, base) {
  let url;
  try {
    url = new URL(pathname, base);
  } catch {
    throw new Error("Refusing an invalid Deployka CLI API route.");
  }
  if (
    url.origin !== base ||
    !url.pathname.startsWith("/api/cli/v1/") ||
    /(^|\/)\.\.?(\/|$)|%2e|%2f|%5c/i.test(pathname)
  ) {
    throw new Error(
      "Refusing to send a CLI credential outside the Deployka CLI API.",
    );
  }
  return url;
}
