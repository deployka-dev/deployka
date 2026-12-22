function replaceControlCharacters(value, keepLineBreaks) {
  return Array.from(String(value ?? ""), (character) => {
    const codePoint = character.codePointAt(0) ?? 0;
    if (keepLineBreaks && (codePoint === 9 || codePoint === 10)) {
      return character;
    }
    return codePoint < 32 || codePoint === 127 ? "?" : character;
  }).join("");
}

export function safeTerminalText(value) {
  return replaceControlCharacters(value, false);
}

export function safeTerminalMultiline(value) {
  return replaceControlCharacters(value, true);
}
