/**
 * Regenera `docs/prompts-actuales.md` desde el CÓDIGO, no desde la BD.
 *
 * El volcado anterior se hizo a mano y quedó desfasado (A-P11/B-F-05): describía
 * prompts que ya no existían y omitía `narratorPrompt`, `characterCoherencePrompt`
 * y `livingWorldPrompt`. Este script elimina la deriva: si un prompt cambia, se
 * vuelve a ejecutar y el documento vuelve a coincidir carácter a carácter.
 *
 *   npm run dump:prompts -w server
 *
 * No toca la base de datos. Los valores que muestra son los DEFAULTS de serie;
 * una instalación puede tenerlos personalizados en Ajustes (y entonces manda el
 * valor guardado, ver resolveConversationPrompt / LEGACY_HASHES).
 */
import { writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { CONVERSATION_PROMPTS } from '../src/modules/settings/conversation-prompts.js';
import {
  AFFINITY_SELF_REPORT_INSTRUCTION,
  GESTURE_FORMAT_INSTRUCTION,
  HISTORY_ATTRIBUTION_NOTE,
  buildSceneCoherenceBlock,
} from '../src/core/conversation/context-builder.js';
import { MEMORY_EXTRACTION_INSTRUCTION } from '../src/core/conversation/engine.js';
import { SettingsService } from '../src/modules/settings/settings.service.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');

/** Bloque cercado que no se rompe si el prompt contiene ``` (no es el caso, pero barato). */
function fence(text: string): string {
  return ['````text', text, '````'].join('\n');
}

const sections: string[] = [];

sections.push(`# Prompts actuales (generado automáticamente)\n
> **No editar a mano.** Regenerar con \`npm run dump:prompts -w server\`.
> Fuente: \`CONVERSATION_PROMPTS\` (\`server/src/modules/settings/conversation-prompts.ts\`),
> las constantes de \`context-builder.ts\` y \`MEMORY_EXTRACTION_INSTRUCTION\` (\`engine.ts\`).
> Son los **defaults de serie**: una instalación puede tenerlos personalizados en Ajustes.
> Para saber qué prompt corre en cada ruta, ver §"Qué prompt manda en cada ruta".\n`);

// ── 1. Prompts editables (los 6 de CONVERSATION_PROMPTS) ─────────────────────
sections.push(`## 1. Prompts editables — \`CONVERSATION_PROMPTS\`\n`);
sections.push(`Estos seis valores se guardan por instalación en la tabla \`settings\`. Un valor
personalizado **no se sobrescribe**; \`resolveConversationPrompt\` solo sustituye las
copias de serie reconocidas por su hash (\`LEGACY_HASHES\`).\n`);

for (const [key, value] of Object.entries(CONVERSATION_PROMPTS)) {
  const where = key === 'responseFormatPrompt' ? 'modo personaje'
    : key === 'narratorPrompt' ? 'modo narrador'
    : 'ambos modos';
  sections.push(`### \`${key}\` — ${where}\n\n${fence(value)}\n`);
}

// ── 2. Bloques de prompt fijos en código ────────────────────────────────────
sections.push(`## 2. Bloques fijos en código (no editables desde Ajustes)\n`);
sections.push(`### \`AFFINITY_SELF_REPORT_INSTRUCTION\` — solo si \`fastLlmEnabled = false\` (default)

Inyectado al final del bloque de afinidad. La calibración ±1/±2 es deliberada.

${fence(AFFINITY_SELF_REPORT_INSTRUCTION)}

### \`GESTURE_FORMAT_INSTRUCTION\` — solo modo narrador

En modo personaje **no se inyecta**: el formato de ese modo es solo diálogo y esta
guía lo contradecía en el mismo system message (ver §0 del informe de mejoras).

${fence(GESTURE_FORMAT_INSTRUCTION)}

### \`HISTORY_ATTRIBUTION_NOTE\` — modo personaje

El historial prefija cada intervención con \`**Nombre:**\`; esta nota explica que es
una marca del registro y que la respuesta no debe copiarla.

${fence(HISTORY_ATTRIBUTION_NOTE)}

### \`buildSceneCoherenceBlock\` — ambos modos, texto según el modo

Con ubicación \`X\`:

**Modo narrador:**

${fence(buildSceneCoherenceBlock('X', true))}

**Modo personaje:**

${fence(buildSceneCoherenceBlock('X', false))}

### \`MEMORY_EXTRACTION_INSTRUCTION\` — extracción de memorias vía director de escena

${fence(MEMORY_EXTRACTION_INSTRUCTION)}
`);

// ── 3. Defaults de settings que son prompts ─────────────────────────────────
const defaults = new SettingsService().getDefaults();
sections.push(`## 3. Prompts que viven en los defaults de \`settings\` pero no en \`CONVERSATION_PROMPTS\`\n`);
sections.push(`No pasan por \`resolveConversationPrompt\`: a una instalación existente solo le
llegan mediante el array de parches de \`server/src/db/migrations.ts\` (\`PROMPT_FIXES\`).
Cualquier cambio de texto aquí **exige un par nuevo en \`PROMPT_FIXES\`**.\n`);
for (const key of ['memoryInjectionPrompt', 'fastLlmAnalysisPrompt', 'contextIndexInjectionPrompt'] as const) {
  const value = defaults[key];
  if (typeof value === 'string') sections.push(`### \`${key}\`\n\n${fence(value)}\n`);
}

// ── 4. Qué prompt manda en cada ruta ────────────────────────────────────────
sections.push(`## 4. Qué prompt manda en cada ruta

| Tema | \`fastLlmEnabled = false\` (default) | \`fastLlmEnabled = true\` |
|---|---|---|
| Afinidad | \`AFFINITY_SELF_REPORT_INSTRUCTION\` (el modelo emite \`[AFINIDAD:…]\`) | \`fastLlmAnalysisPrompt\` (analizador aparte) |
| Memorias | \`MEMORY_EXTRACTION_INSTRUCTION\` (director de escena) | \`fastLlmAnalysisPrompt\` |
| Ubicación | \`buildSceneCoherenceBlock\` + \`[UBICACION:…]\` | igual |

**Incompatibilidad conocida (bloqueada, pendiente de decisión):** el autoinforme pide
±1/±2 y permite cualquier magnitud, mientras \`fastLlmAnalysisPrompt\` exige un delta
mínimo de ±5 y prohíbe los tipos \`relacion\`/\`preferencia\`, que
\`MEMORY_EXTRACTION_INSTRUCTION\` sí admite. Con la configuración por defecto solo corre
el primero. Hasta que se decida la política única, la documentación no debe presentar
uno como "el" reglamento.
`);

const out = sections.join('\n');
const target = path.join(ROOT, 'docs/prompts-actuales.md');
writeFileSync(target, out, 'utf8');
console.log(`wrote ${target} (${out.length} bytes)`);
