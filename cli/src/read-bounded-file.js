const READ_CHUNK_BYTES = 64 * 1024;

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
