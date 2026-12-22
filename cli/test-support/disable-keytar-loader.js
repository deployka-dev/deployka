export async function resolve(specifier, context, nextResolve) {
  if (specifier === "keytar") {
    const error = new Error("keytar disabled for isolated CLI tests");
    error.code = "ERR_MODULE_NOT_FOUND";
    throw error;
  }
  return nextResolve(specifier, context);
}
