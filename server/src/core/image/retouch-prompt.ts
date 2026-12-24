/** Petición al LLM para retocar un prompt de imagen según lo que pide el usuario. */
export function buildRetouchPrompt(originalPrompt: string, instructions: string): string {
  return (
    `You edit prompts for an AI image generator. Below is the prompt that produced an image, and the changes the user wants.\n` +
    `Rewrite the prompt so that the new image shows those changes.\n\n` +
    `RULES:\n` +
    `- Apply every requested change, and make it explicit and concrete in the prompt.\n` +
    `- Keep everything the user did not mention: characters and their appearance, clothing, setting, lighting, framing and art style, with the same wording where possible. Do not invent details nobody asked for.\n` +
    `- Go through the original from start to end and keep every section (sections may be separated by "|"): characters, setting, lighting, camera and style. Only drop a section if the user asked to remove what it describes.\n` +
    `- Remove or rewrite EVERY phrase that contradicts a change, wherever it appears: the same trait is often described more than once (expression, mouth, eyes, mood, pose, hands, clothing, light). E.g. if a character must smile, no serious, cold or grim expression may remain.\n` +
    `- Before answering, reread your prompt phrase by phrase and fix anything that still describes the old version.\n` +
    `- Describe the final image directly. Never mention the edit itself ("change", "instead of", "now", "no longer").\n` +
    `- Keep the language, structure and approximate length of the original prompt, even if the user writes in another language.\n` +
    `- Output ONLY the new prompt: no explanations, titles, quotes or markdown.\n\n` +
    `ORIGINAL PROMPT:\n<<<\n${originalPrompt}\n>>>\n\n` +
    `CHANGES REQUESTED BY THE USER:\n<<<\n${instructions}\n>>>\n\n` +
    `NEW PROMPT:`
  );
}

/** Quita los envoltorios que algunos modelos añaden aunque se les pida solo el prompt. */
export function cleanRetouchedPrompt(output: string): string {
  return output
    .trim()
    .replace(/^```\w*\s*\n?|\n?```$/g, '')
    .replace(/^<<<\s*|\s*>>>$/g, '')
    .replace(/^\**new prompt\s*:\**\s*/i, '')
    .replace(/^(["“])([\s\S]*)["”]$/, '$2')
    .trim();
}
