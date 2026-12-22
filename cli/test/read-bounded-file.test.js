import assert from "node:assert/strict";
import test from "node:test";
import { readBoundedFile } from "../src/read-bounded-file.js";

function fakeHandle(contents) {
  let offset = 0;
  return {
    async read(buffer, bufferOffset, length) {
      const bytesRead = Math.min(length, contents.length - offset);
      if (bytesRead > 0) {
        contents.copy(buffer, bufferOffset, offset, offset + bytesRead);
        offset += bytesRead;
      }
      return { bytesRead };
    },
    get bytesConsumed() {
      return offset;
    },
  };
}

test("bounded file reader accepts an input exactly at the cap", async () => {
  const handle = fakeHandle(Buffer.from("12345"));
  assert.deepEqual(
    await readBoundedFile(handle, 5, "too large"),
    Buffer.from("12345"),
  );
  assert.equal(handle.bytesConsumed, 5);
});

test("bounded file reader reads at most one byte beyond the cap", async () => {
  const handle = fakeHandle(Buffer.alloc(1024 * 1024, 0x61));
  await assert.rejects(
    readBoundedFile(handle, 5, "source exceeds cap"),
    /source exceeds cap/,
  );
  assert.equal(handle.bytesConsumed, 6);
});

test("bounded file reader handles empty files and a zero-byte budget", async () => {
  assert.deepEqual(
    await readBoundedFile(fakeHandle(Buffer.alloc(0)), 0, "too large"),
    Buffer.alloc(0),
  );
  const handle = fakeHandle(Buffer.from("x"));
  await assert.rejects(
    readBoundedFile(handle, 0, "source exceeds cap"),
    /source exceeds cap/,
  );
  assert.equal(handle.bytesConsumed, 1);
});
