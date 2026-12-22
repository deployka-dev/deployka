import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import {
  API_VERSION_HEADER,
  assertApiCompatible,
  assertCliRoute,
  CLIENT_VERSION,
} from "../src/api-contract.js";

test("the client version matches the package version", () => {
  const packageJson = JSON.parse(
    readFileSync(new URL("../package.json", import.meta.url), "utf8"),
  );
  assert.equal(CLIENT_VERSION, packageJson.version);
});

const headers = (value) =>
  new Headers(value ? { [API_VERSION_HEADER]: value } : {});

test("missing server version headers stay compatible with older servers", () => {
  assert.doesNotThrow(() => assertApiCompatible(headers()));
  assert.doesNotThrow(() => assertApiCompatible(headers("1")));
});

test("a future server API version fails with an actionable update message", () => {
  assert.throws(
    () => assertApiCompatible(headers("2")),
    (error) =>
      error.status === 426 &&
      /not supported/.test(error.message) &&
      error.message.includes(CLIENT_VERSION),
  );
});

test("CLI credentials cannot be sent outside the CLI route after URL normalization", () => {
  const base = "https://deployka.dev";
  assert.equal(
    assertCliRoute("/api/cli/v1/me", base).href,
    "https://deployka.dev/api/cli/v1/me",
  );
  assert.throws(() => assertCliRoute("/api/admin/users", base));
  assert.throws(() => assertCliRoute("/api/cli/v1/../../admin/users", base));
  assert.throws(() => assertCliRoute("/api/cli/v1/%2e%2e/admin", base));
  assert.throws(() => assertCliRoute("https://evil.example/api/cli/v1/me", base));
});
