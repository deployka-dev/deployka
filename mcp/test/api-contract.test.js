import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import {
  API_VERSION_HEADER,
  assertApiCompatible,
  CLIENT_VERSION,
} from "../src/api-contract.js";

test("MCP accepts a missing or matching server version", () => {
  assert.doesNotThrow(() => assertApiCompatible(new Headers()));
  assert.doesNotThrow(() =>
    assertApiCompatible(new Headers({ [API_VERSION_HEADER]: "1" })),
  );
});

test("MCP rejects a future server API version with an update message", () => {
  assert.throws(
    () => assertApiCompatible(new Headers({ [API_VERSION_HEADER]: "2" })),
    (error) =>
      error.status === 426 &&
      /not supported/.test(error.message) &&
      error.message.includes(CLIENT_VERSION),
  );
});

test("the MCP client version matches the package version", () => {
  const packageJson = JSON.parse(
    readFileSync(new URL("../package.json", import.meta.url), "utf8"),
  );
  assert.equal(CLIENT_VERSION, packageJson.version);
});
