export async function resolve(specifier, context, nextResolve) {
  if (specifier === "keytar") {
    return {
      url: new URL("./mock-keytar.js", import.meta.url).href,
      shortCircuit: true,
    };
  }
  return nextResolve(specifier, context);
}
