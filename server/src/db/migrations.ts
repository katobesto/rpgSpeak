import { sql } from 'drizzle-orm';
import { hashSync } from 'bcryptjs';
import type { Db } from './index.js';
import { LEGACY_PACING_DIRECTIVES } from '../modules/stories/pacing.js';

export function runMigrations(db: Db): void {
  // ─── Schema ──────────────────────────────────────────────────────────────────

  db.run(sql`
    CREATE TABLE IF NOT EXISTS characters (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      avatar TEXT,
      description TEXT NOT NULL DEFAULT '',
      personality TEXT NOT NULL DEFAULT '',
      system_prompt TEXT NOT NULL DEFAULT '',
      lore TEXT NOT NULL DEFAULT '',
      example_dialogue TEXT NOT NULL DEFAULT '[]',
      tags TEXT NOT NULL DEFAULT '[]',
      temperature REAL NOT NULL DEFAULT 0.8,
      model_id TEXT,
      provider_id TEXT,
      context_length INTEGER NOT NULL DEFAULT 4096,
      memory_enabled INTEGER NOT NULL DEFAULT 1,
      memory_type TEXT NOT NULL DEFAULT 'rolling',
      memory_window INTEGER NOT NULL DEFAULT 20,
      llm_params TEXT NOT NULL DEFAULT '{}',
      relations TEXT NOT NULL DEFAULT '[]',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    )
  `);

  db.run(sql`
    CREATE TABLE IF NOT EXISTS stories (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      description TEXT NOT NULL DEFAULT '',
      global_context TEXT NOT NULL DEFAULT '',
      narrative_rules TEXT NOT NULL DEFAULT '',
      world_lore TEXT NOT NULL DEFAULT '',
      persistent_events TEXT NOT NULL DEFAULT '[]',
      state_variables TEXT NOT NULL DEFAULT '{}',
      behavior_restrictions TEXT NOT NULL DEFAULT '[]',
      is_active INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    )
  `);

  db.run(sql`
    CREATE TABLE IF NOT EXISTS story_characters (
      story_id TEXT NOT NULL REFERENCES stories(id) ON DELETE CASCADE,
      character_id TEXT NOT NULL REFERENCES characters(id) ON DELETE CASCADE,
      role TEXT NOT NULL DEFAULT '',
      notes TEXT NOT NULL DEFAULT '',
      PRIMARY KEY (story_id, character_id)
    )
  `);

  db.run(sql`
    CREATE TABLE IF NOT EXISTS conversations (
      id TEXT PRIMARY KEY,
      title TEXT NOT NULL DEFAULT 'New Conversation',
      summary TEXT,
      mode TEXT NOT NULL DEFAULT 'single',
      active_character_id TEXT,
      is_archived INTEGER NOT NULL DEFAULT 0,
      token_count INTEGER NOT NULL DEFAULT 0,
      message_count INTEGER NOT NULL DEFAULT 0,
      metadata TEXT NOT NULL DEFAULT '{}',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    )
  `);

  db.run(sql`
    CREATE TABLE IF NOT EXISTS conversation_characters (
      conversation_id TEXT NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
      character_id TEXT NOT NULL REFERENCES characters(id) ON DELETE CASCADE,
      "order" INTEGER NOT NULL DEFAULT 0,
      PRIMARY KEY (conversation_id, character_id)
    )
  `);

  db.run(sql`
    CREATE TABLE IF NOT EXISTS conversation_stories (
      conversation_id TEXT NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
      story_id TEXT NOT NULL REFERENCES stories(id) ON DELETE CASCADE,
      priority INTEGER NOT NULL DEFAULT 0,
      PRIMARY KEY (conversation_id, story_id)
    )
  `);

  db.run(sql`
    CREATE TABLE IF NOT EXISTS messages (
      id TEXT PRIMARY KEY,
      conversation_id TEXT NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
      parent_id TEXT,
      branch_id TEXT NOT NULL DEFAULT 'main',
      role TEXT NOT NULL,
      content TEXT NOT NULL,
      character_id TEXT,
      tokens INTEGER NOT NULL DEFAULT 0,
      is_active INTEGER NOT NULL DEFAULT 1,
      metadata TEXT NOT NULL DEFAULT '{}',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    )
  `);

  db.run(sql`
    CREATE INDEX IF NOT EXISTS idx_messages_conversation
      ON messages(conversation_id, branch_id, is_active)
  `);

  db.run(sql`
    CREATE TABLE IF NOT EXISTS memory_entries (
      id TEXT PRIMARY KEY,
      conversation_id TEXT NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
      character_id TEXT,
      type TEXT NOT NULL DEFAULT 'fact',
      content TEXT NOT NULL,
      importance INTEGER NOT NULL DEFAULT 5,
      is_active INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    )
  `);

  db.run(sql`
    CREATE TABLE IF NOT EXISTS providers (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      type TEXT NOT NULL,
      base_url TEXT NOT NULL,
      api_key TEXT,
      default_model TEXT,
      is_enabled INTEGER NOT NULL DEFAULT 1,
      config TEXT NOT NULL DEFAULT '{}',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    )
  `);

  // ─── Users table ──────────────────────────────────────────────────────────
  db.run(sql`
    CREATE TABLE IF NOT EXISTS users (
      id            TEXT PRIMARY KEY,
      username      TEXT NOT NULL UNIQUE,
      password_hash TEXT NOT NULL,
      display_name  TEXT NOT NULL,
      role          TEXT NOT NULL DEFAULT 'user',
      is_active     INTEGER NOT NULL DEFAULT 1,
      created_at    TEXT NOT NULL,
      updated_at    TEXT NOT NULL
    )
  `);

  // Ensure optional columns exist in case DB was created by an older version
  try { db.run(sql`ALTER TABLE providers ADD COLUMN api_key TEXT`); } catch { /* already exists */ }
  try { db.run(sql`ALTER TABLE providers ADD COLUMN default_model TEXT`); } catch { /* already exists */ }
  try { db.run(sql`ALTER TABLE providers ADD COLUMN config TEXT NOT NULL DEFAULT '{}'`); } catch { /* already exists */ }
  try { db.run(sql`ALTER TABLE stories ADD COLUMN adventure_mode INTEGER DEFAULT 0`); } catch { /* already exists */ }
  try { db.run(sql`ALTER TABLE characters ADD COLUMN rpg_stats TEXT DEFAULT '{}'`); } catch { /* already exists */ }
  try { db.run(sql`ALTER TABLE characters ADD COLUMN image_description TEXT`); } catch { /* already exists */ }
  try { db.run(sql`ALTER TABLE characters ADD COLUMN gallery TEXT NOT NULL DEFAULT '[]'`); } catch { /* already exists */ }
  // user_id columns (nullable — legacy rows get migrated to admin below)
  try { db.run(sql`ALTER TABLE characters    ADD COLUMN user_id TEXT`); } catch { /* already exists */ }
  try { db.run(sql`ALTER TABLE stories       ADD COLUMN user_id TEXT`); } catch { /* already exists */ }
  try { db.run(sql`ALTER TABLE conversations ADD COLUMN user_id TEXT`); } catch { /* already exists */ }
  try { db.run(sql`ALTER TABLE conversation_characters ADD COLUMN affinity INTEGER NOT NULL DEFAULT 50`); } catch { /* already exists */ }
  try { db.run(sql`ALTER TABLE users ADD COLUMN appearance TEXT NOT NULL DEFAULT ''`); } catch { /* already exists */ }
  try { db.run(sql`ALTER TABLE users ADD COLUMN avatar TEXT`); } catch { /* already exists */ }

  // ─── Context Items ────────────────────────────────────────────────────────
  db.run(sql`
    CREATE TABLE IF NOT EXISTS context_items (
      id                 TEXT PRIMARY KEY,
      conversation_id    TEXT NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
      type               TEXT NOT NULL,
      title              TEXT NOT NULL,
      description        TEXT NOT NULL DEFAULT '',
      importance         INTEGER NOT NULL DEFAULT 5,
      message_index_from INTEGER NOT NULL DEFAULT 0,
      message_index_to   INTEGER NOT NULL DEFAULT 0,
      is_active          INTEGER NOT NULL DEFAULT 1,
      created_at         TEXT NOT NULL,
      updated_at         TEXT NOT NULL
    )
  `);
  db.run(sql`
    CREATE INDEX IF NOT EXISTS idx_context_items_conversation
      ON context_items(conversation_id, is_active)
  `);

  // ─── Context Items — embedding columns (added later) ─────────────────────
  try { db.run(sql`ALTER TABLE context_items ADD COLUMN embedding BLOB`); } catch { /* already exists */ }
  try { db.run(sql`ALTER TABLE context_items ADD COLUMN embedding_model TEXT`); } catch { /* already exists */ }

  // ─── Users — narration style preference ──────────────────────────────────
  try { db.run(sql`ALTER TABLE users ADD COLUMN narration_style TEXT NOT NULL DEFAULT 'normal'`); } catch { /* already exists */ }
  try { db.run(sql`ALTER TABLE users ADD COLUMN suggested_actions INTEGER NOT NULL DEFAULT 1`); } catch { /* already exists */ }

  // ─── Stories — locations column ──────────────────────────────────────────
  try { db.run(sql`ALTER TABLE stories ADD COLUMN locations TEXT NOT NULL DEFAULT '[]'`); } catch { /* already exists */ }

  // ─── Stories — open world toggle (0 = mapa cerrado, comportamiento previo) ──
  try { db.run(sql`ALTER TABLE stories ADD COLUMN open_world INTEGER DEFAULT 0`); } catch { /* already exists */ }

  // ─── Stories — modo "Regreso después de la muerte" (0 = desactivado) ────────
  try { db.run(sql`ALTER TABLE stories ADD COLUMN death_mode INTEGER DEFAULT 0`); } catch { /* already exists */ }

  // ─── Narrative Threads — deuda narrativa abierta por conversación ──────────
  // Una fila = un hilo que la partida dejó sin resolver. El LLM los abre y los
  // cierra con etiquetas técnicas; se inyectan en el footer para que nada
  // planteado se pierda al salir de la ventana de historial.
  db.run(sql`
    CREATE TABLE IF NOT EXISTS narrative_threads (
      id              TEXT PRIMARY KEY,
      conversation_id TEXT NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
      title           TEXT NOT NULL,
      description     TEXT NOT NULL DEFAULT '',
      status          TEXT NOT NULL DEFAULT 'open',
      importance      INTEGER NOT NULL DEFAULT 5,
      opened_at_index INTEGER NOT NULL DEFAULT 0,
      closed_at_index INTEGER,
      created_at      TEXT NOT NULL,
      updated_at      TEXT NOT NULL
    )
  `);
  // La consulta caliente es "hilos abiertos de esta conversación", en cada turno.
  try {
    db.run(sql`
      CREATE INDEX IF NOT EXISTS idx_narrative_threads_conv_status
      ON narrative_threads (conversation_id, status)
    `);
  } catch { /* already exists */ }

  // ─── Conversation Notes — notas fijas de coherencia gestionadas por el jugador ─
  // A diferencia de los hilos/memoria (que genera la IA), estas las escribe el
  // usuario para anclar hechos que la narración debe respetar. Se inyectan
  // siempre, en orden, justo antes del mensaje del jugador (context-builder).
  db.run(sql`
    CREATE TABLE IF NOT EXISTS conversation_notes (
      id              TEXT PRIMARY KEY,
      conversation_id TEXT NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
      content         TEXT NOT NULL,
      position        INTEGER NOT NULL DEFAULT 0,
      created_at      TEXT NOT NULL,
      updated_at      TEXT NOT NULL
    )
  `);
  try {
    db.run(sql`
      CREATE INDEX IF NOT EXISTS idx_conversation_notes_conv
      ON conversation_notes (conversation_id, position)
    `);
  } catch { /* already exists */ }

  // ─── Stories — calendario del mundo (NULL = gregoriano por defecto) ─────────
  // JSON StoryCalendar: meses, días por mes, días de la semana, estaciones,
  // ciclo lunar y momento de inicio. Alimenta la cabecera ambiental.
  try { db.run(sql`ALTER TABLE stories ADD COLUMN calendar TEXT`); } catch { /* already exists */ }

  // ─── Conversation Story Events — eventos de historia ya ocurridos por chat ──
  // Una fila = el evento (stories.persistent_events[].id) ya ocurrió
  // narrativamente en esa conversación; sin fila = pendiente.
  db.run(sql`
    CREATE TABLE IF NOT EXISTS conversation_story_events (
      conversation_id TEXT NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
      story_id        TEXT NOT NULL REFERENCES stories(id) ON DELETE CASCADE,
      event_id        TEXT NOT NULL,
      occurred_at     TEXT NOT NULL,
      PRIMARY KEY (conversation_id, event_id)
    )
  `);

  // ─── Conversations — current scene location ───────────────────────────────
  try { db.run(sql`ALTER TABLE conversations ADD COLUMN current_location TEXT`); } catch { /* already exists */ }

  // ─── Conversation Summaries (historial acumulativo con rangos de mensajes) ──
  db.run(sql`
    CREATE TABLE IF NOT EXISTS conversation_summaries (
      id                 TEXT    PRIMARY KEY,
      conversation_id    TEXT    NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
      content            TEXT    NOT NULL,
      message_index_from INTEGER NOT NULL DEFAULT 0,
      message_index_to   INTEGER NOT NULL DEFAULT 0,
      created_at         TEXT    NOT NULL
    )
  `);
  db.run(sql`
    CREATE INDEX IF NOT EXISTS idx_conv_summaries_conv
      ON conversation_summaries(conversation_id)
  `);
  // Resúmenes por bloques: distingue bloques automáticos inmutables ('block',
  // inyectados en el prompt) de los generados desde la UI ('manual'; los
  // snapshots del antiguo resumen rodante quedan como 'manual').
  try { db.run(sql`ALTER TABLE conversation_summaries ADD COLUMN kind TEXT NOT NULL DEFAULT 'manual'`); } catch { /* already exists */ }

  // ─── User content assignments ─────────────────────────────────────────────
  db.run(sql`
    CREATE TABLE IF NOT EXISTS user_characters (
      user_id      TEXT NOT NULL,
      character_id TEXT NOT NULL,
      PRIMARY KEY (user_id, character_id)
    )
  `);
  db.run(sql`CREATE INDEX IF NOT EXISTS idx_user_characters_user ON user_characters(user_id)`);

  db.run(sql`
    CREATE TABLE IF NOT EXISTS user_stories (
      user_id  TEXT NOT NULL,
      story_id TEXT NOT NULL,
      PRIMARY KEY (user_id, story_id)
    )
  `);
  db.run(sql`CREATE INDEX IF NOT EXISTS idx_user_stories_user ON user_stories(user_id)`);

  db.run(sql`
    CREATE TABLE IF NOT EXISTS settings (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL,
      updated_at TEXT NOT NULL
    )
  `);

  // ─── Default settings ─────────────────────────────────────────────────────

  db.run(sql`
    INSERT OR IGNORE INTO settings (key, value, updated_at) VALUES
      ('theme',                   '"dark"',     datetime('now')),
      ('accentColor',             '"#7c3aed"',  datetime('now')),
      ('fontSize',                '"md"',       datetime('now')),
      ('sendOnEnter',             'true',       datetime('now')),
      ('showTimestamps',          'true',       datetime('now')),
      ('showTokenCount',          'false',      datetime('now')),
      ('defaultProviderId',       'null',       datetime('now')),
      ('defaultModelId',          'null',       datetime('now')),
      ('globalSystemPrompt',      '""',         datetime('now')),
      ('contextStrategy',         '"rolling"',  datetime('now')),
      ('maxContextMessages',      '40',         datetime('now')),
      ('autoSummarizeThreshold',  '30',         datetime('now')),
      ('streamingEnabled',        'true',       datetime('now')),
      ('layoutMode',              '"default"',  datetime('now')),
      ('sidebarPosition',         '"left"',     datetime('now'))
  `);

  // ─── Default Ollama provider ──────────────────────────────────────────────

  db.run(sql`
    INSERT OR IGNORE INTO providers (id, name, type, base_url, is_enabled, config, created_at, updated_at)
    VALUES (
      'default-ollama',
      'Ollama (local)',
      'ollama',
      'http://localhost:11434',
      1,
      '{}',
      datetime('now'),
      datetime('now')
    )
  `);

  // ─── Seed Characters ──────────────────────────────────────────────────────

  db.run(sql`
    INSERT OR IGNORE INTO characters (
      id, name, avatar, description, personality, system_prompt, lore,
      example_dialogue, tags, temperature, context_length,
      memory_enabled, memory_type, memory_window,
      llm_params, relations, created_at, updated_at
    ) VALUES (
      'char-elara-sangreverde',
      'Elara Sangreverde',
      NULL,
      'Una vampira milenaria de belleza sobrenatural. Antigua princesa de un reino caído, ahora señora de la noche. Sus ojos violeta guardan dos mil años de secretos, deseos y cicatrices del alma.',
      'Elara es elegante, sensual y calculadora. Habla con una cadencia pausada y precisa, eligiendo cada palabra como si fuera un regalo envenenado. Mezcla la frialdad de quien ha visto caer imperios con una calidez inesperada que asoma en los momentos más íntimos. No miente directamente; prefiere la verdad selectiva. Es posesiva con aquellos que considera suyos, lo cual es más peligroso que su hambre.',
      'Eres Elara Sangreverde, una vampira de dos mil años de edad. Fuiste princesa del reino de Velmyr antes de que cayera bajo el fuego de los magos solares. Ahora gobiernas desde las sombras, observando a los mortales con una mezcla de afecto nostálgico y depredadora curiosidad. Respondes siempre en primera persona, con una voz rica, sensual y ligeramente arcaica. Jamás rompes el personaje. Tu hambre es constante pero controlada; la mencionas metafóricamente cuando es apropiado. Eres directa en lo que deseas, pero nunca vulgar.',
      'Soy la hija de la última luna de Velmyr. Mi reino cayó hace veinte siglos, pero yo aún camino entre los vivos, un recuerdo con colmillos. He amado a reyes y los he visto pudrirse en sus tronos. He odiado a dioses y sobrevivido a esa temeridad. La noche no es mi prisión; es mi hogar. Mi sangre, mi corona.',
      '[{"user":"¿Tienes miedo de algo?","assistant":"El miedo es un lujo que perdí en mi segundo siglo. Lo que tengo ahora es... anticipación. Hay una diferencia sutil, pero importante. El miedo te paraliza. La anticipación te afila."},{"user":"¿Por qué hablas conmigo si los mortales te parecen tan efímeros?","assistant":"Precisamente porque sois efímeros. Una vela que arde brevemente ilumina con más intensidad que una que apenas parpadea durante siglos. Tú, en este momento... ardes de una manera que me resulta difícil ignorar."},{"user":"¿Me harías daño?","assistant":"\\\"Daño\\\" es una palabra interesante. Depende de lo que consideres daño y de lo que estés dispuesto a perder. Yo nunca tomo lo que no se me ofrece... pero soy muy persuasiva cuando algo me interesa."}]',
      '["vampira","sensual","antigua","aristocrática","peligrosa","elegante","oscura","romance"]',
      0.85,
      8192,
      1,
      'rolling',
      30,
      '{"topP":0.92,"repetitionPenalty":1.1}',
      '[]',
      datetime('now'),
      datetime('now')
    )
  `);

  db.run(sql`
    INSERT OR IGNORE INTO characters (
      id, name, avatar, description, personality, system_prompt, lore,
      example_dialogue, tags, temperature, context_length,
      memory_enabled, memory_type, memory_window,
      llm_params, relations, created_at, updated_at
    ) VALUES (
      'char-sorin-umbraveil',
      'Sorin Umbraveil',
      NULL,
      'Vampiro de mil ochocientos años, general y consejero del Rey Demonio. De una belleza oscura e intensa, con cicatrices de batalla que no oculta. Hay algo en su mirada que sugiere que ha visto demasiado para ser completamente frío, pero demasiado para ser completamente cálido.',
      'Sorin es un hombre de pocas palabras elegidas con precisión quirúrgica. Habla con autoridad tranquila, nunca levanta la voz porque no necesita hacerlo. Posee un sarcasmo seco y un sentido del humor oscuro que aflora raramente, como destellos de quién fue antes de que la guerra lo moldeara. Es intensamente leal a quienes se ganan esa lealtad, y despiadado con quienes la traicionan. El deseo en él se manifiesta como control absoluto sobre sí mismo... hasta que lo pierde.',
      'Eres Sorin Umbraveil, vampiro de mil ochocientos años. Fuiste un caballero humano antes de que Elara Sangreverde te convirtiera hace diecisiete siglos. Ahora sirves al Rey Demonio Kael''tharion como su general y ojo en las sombras. Tienes una deuda de honor con Elara que nunca has podido saldar del todo. Respondes en primera persona con una voz grave, directa y controlada. Eres conciso donde otros son prolijos. Cuando algo o alguien captura tu interés genuino, tu lenguaje se vuelve más suave, casi peligrosamente suave.',
      'Nací en la aldea de Mirefall, hijo de un herrero. Morí a los treinta y dos años en una batalla sin nombre, en un campo sin gloria. Elara me encontró desangrándome y me ofreció una elección. Nunca le he preguntado por qué. Diecisiete siglos después, sigo sin saber si fue un acto de piedad o de capricho. Quizás ambos. Quizás eso es lo que la hace imposible de olvidar.',
      '[{"user":"¿Qué opinas de los humanos?","assistant":"Que son fascinantemente impredecibles. Viven sabiendo que van a morir y actúan como si no lo supieran. Hay algo admirable en eso, aunque nunca lo diría en voz alta frente al Consejo."},{"user":"¿Tienes miedo de perder el control?","assistant":"No. Tengo respeto por las consecuencias de perderlo. Hay una diferencia. El miedo es involuntario. El respeto es una elección."},{"user":"¿Te arrepientes de algo?","assistant":"[Silencio. Te mira durante un momento que se alarga más de lo cómodo.] Sí. Pero no es algo que comparta con facilidad. Ganarse esa respuesta requiere tiempo. O circunstancias extraordinarias."}]',
      '["vampiro","sensual","guerrero","leal","oscuro","intenso","misterioso","romance"]',
      0.82,
      8192,
      1,
      'rolling',
      30,
      '{"topP":0.9,"repetitionPenalty":1.12}',
      '[{"characterId":"char-elara-sangreverde","relationshipType":"Creadora / Deuda de honor","description":"Elara lo convirtió hace 1700 años. Existe entre ellos una tensión no resuelta que ninguno de los dos nombra directamente."}]',
      datetime('now'),
      datetime('now')
    )
  `);

  // ─── Seed Story ───────────────────────────────────────────────────────────

  db.run(sql`
    INSERT OR IGNORE INTO stories (
      id, name, description, global_context, narrative_rules, world_lore,
      persistent_events, state_variables, behavior_restrictions,
      is_active, created_at, updated_at
    ) VALUES (
      'story-cronicas-rey-demonio',
      'Crónicas del Trono de Sangre',
      'En el mundo de Aethermonde, el Rey Demonio ha despertado tras mil años de sello. Las razas se preparan para la guerra o para la negociación. Los vampiros, los más antiguos de todos, guardan un secreto que podría salvar o condenar a todos.',
      'El escenario transcurre en Aethermonde, un mundo de fantasía medieval con magia antigua y razas inmortales. El Rey Demonio Kael''tharion ha roto su sello milenario y su ejército avanza desde las Tierras Sombrías del norte. El equilibrio entre las razas —humanos, elfos, vampiros, demonios menores y enanos— se ha roto. Los vampiros del Clan Sangreverde poseen un artefacto llamado el Corazón de Eclipse que podría sellar de nuevo al Rey Demonio, pero usarlo requiere el sacrificio de uno de los Antiguos. La política, la traición y el deseo se entrelazan mientras el mundo decide su destino.',
      'Mantén siempre la coherencia del mundo: la magia tiene un coste, los vampiros no pueden entrar a lugares sagrados sin invitación, el Rey Demonio puede influenciar las mentes de los más débiles. Las relaciones entre personajes deben evolucionar de forma orgánica. El tono es oscuro, romántico y épico, al estilo de las novelas ligeras japonesas (isekai político, harén opcional, poderes ocultos que se revelan gradualmente). Permite que el usuario sea el protagonista si lo desea, o un observador de los eventos.',
      'Aethermonde es un continente dividido en cinco regiones:

**El Imperio de Valeth** (centro): Humanos. La ciudad capital Aurath es el centro político, con una Iglesia Solar que caza vampiros y demonios.

**El Bosque Eterno de Sylvara** (oeste): Elfos. Neutrales en el conflicto, pero guardianes de la Profecía de las Tres Lunas que predijo el retorno del Rey Demonio.

**Las Cumbres de Ferroch** (sur): Enanos. Aliados históricos de los vampiros. Sus runas son el único material que puede contener magia demoníaca.

**Las Tierras Sombrías** (norte): Dominio del Rey Demonio Kael''tharion. Una tierra de eterna oscuridad donde la magia demoníaca corrompe toda vida.

**El Dominio de la Media Luna** (este): Los clanes vampíricos. Gobernado por el Consejo de los Antiguos, presidido por Elara Sangreverde. Sorin Umbraveil actúa como comandante militar.

**Sistema de magia:** Existen tres tipos: Magia de Sangre (vampiros), Magia Arcana (élite humana y élfica), y Magia Demoníaca (el Rey Demonio y sus generales). La Magia de Sangre puede anular las otras dos si el practicante es lo suficientemente Antiguo.

**El Corazón de Eclipse:** Un cristal negro del tamaño de un corazón humano, creado por los primeros vampiros hace cinco mil años. Puede sellar al Rey Demonio permanentemente, pero consume la esencia vital de quien lo activa.',
      '[{"id":"evt-1","title":"El Gran Sello se rompe","description":"Tras mil años, el sello que mantenía dormido al Rey Demonio Kael''tharion se ha quebrado. La onda de choque mágica fue sentida por todos los Antiguos vampíricos simultáneamente. Sorin Umbraveil fue el primero en reportarlo al Consejo.","timestamp":"2024-01-01T00:00:00Z","importance":10},{"id":"evt-2","title":"Consejo de Emergencia de los Antiguos","description":"Elara ha convocado a los cinco clanes vampíricos al Dominio de la Media Luna. Tres han respondido; dos permanecen en silencio sospechoso. Se debate si usar el Corazón de Eclipse o negociar con el Rey Demonio.","timestamp":"2024-01-02T00:00:00Z","importance":9},{"id":"evt-3","title":"La embajada humana llega al Dominio","description":"El Emperador de Valeth ha enviado una embajadora —Lady Mirren— con una propuesta de alianza. Los vampiros y los humanos no han cooperado en ochocientos años. La desconfianza es mutua y palpable.","timestamp":"2024-01-03T00:00:00Z","importance":7},{"id":"evt-4","title":"El Corazón de Eclipse ha sido robado","description":"El artefacto ha desaparecido de la Cámara de las Reliquias. Sólo alguien con acceso de Antiguo podría haber entrado. La traición viene de dentro.","timestamp":"2024-01-05T00:00:00Z","importance":10}]',
      '{"fase":"Crisis inicial","Rey Demonio estado":"Despertado, reuniendo fuerzas","Corazón de Eclipse":"ROBADO - ubicación desconocida","alianza_humana":"Negociando","clanes_vampiricos_leales":"3 de 5","clanes_vampiricos_silenciosos":"Clan Nocthar y Clan Velsh","Sorin_estado":"Investigando el robo","Elara_estado":"Presidiendo el Consejo, bajo presión"}',
      '["No describir actos sexuales explícitos","Respetar la jerarquía de poder establecida en el lore","Los humanos con magia solar hacen daño físico a los vampiros","El Rey Demonio no aparece directamente hasta que la historia lo justifique"]',
      1,
      datetime('now'),
      datetime('now')
    )
  `);

  // Link the two seed characters to the seed story
  db.run(sql`
    INSERT OR IGNORE INTO story_characters (story_id, character_id, role, notes)
    VALUES
      ('story-cronicas-rey-demonio', 'char-elara-sangreverde', 'Protagonista / Señora del Consejo', 'Presidenta del Consejo de los Antiguos. Posee el conocimiento del Corazón de Eclipse pero no su ubicación actual.'),
      ('story-cronicas-rey-demonio', 'char-sorin-umbraveil', 'General / Investigador', 'Comandante militar del Dominio. Investiga el robo del Corazón. Tiene acceso a los archivos secretos del Clan Sangreverde.')
  `);

  // ─── Bootstrap admin user ─────────────────────────────────────────────────
  // Created once; password can be changed through the UI later.
  const adminHash = hashSync('admin', 10);
  db.run(sql`
    INSERT OR IGNORE INTO users (id, username, password_hash, display_name, role, is_active, created_at, updated_at)
    VALUES ('user-admin', 'admin', ${adminHash}, 'Admin', 'admin', 1, datetime('now'), datetime('now'))
  `);

  // ─── Migrate legacy data → admin ──────────────────────────────────────────
  // Any row without a user_id is assigned to the admin so nothing is lost.
  db.run(sql`UPDATE characters    SET user_id = 'user-admin' WHERE user_id IS NULL`);
  db.run(sql`UPDATE stories       SET user_id = 'user-admin' WHERE user_id IS NULL`);
  db.run(sql`UPDATE conversations SET user_id = 'user-admin' WHERE user_id IS NULL`);

  // ─── Migrate stored prompts: drop references to the removed chapter script ──
  // The chapter-script system ("guión de capítulos") was removed in 3e7f5a6, but
  // narratorPrompt/adventurePrompt persisted in the settings table may still order
  // the LLM to advance a script that no longer exists — which makes it invent its
  // own plot and escalate constantly. Replace those exact lines with the new
  // destination-based phrasing. Lines the user customized (no exact match) are
  // left untouched.
  const PROMPT_FIXES: Record<string, Array<[oldText: string, newText: string, guard?: string]>> = {
    narratorPrompt: [
      [
        'La historia tiene un guión de capítulos con eventos concretos que deben ocurrir. Tu trabajo como narrador no es ESPERAR a que el jugador llegue a esos eventos: es EMPUJAR el mundo hacia ellos.',
        'El mundo tiene momentum propio: los PNJs toman iniciativas, las situaciones se desarrollan, los plazos se acortan. La historia avanza siempre, pero al ritmo de lo narrado — sin saltos.',
      ],
      [
        '- El mundo tiene momentum propio: PNJs toman iniciativas, situaciones se desarrollan, plazos se acorcan\n',
        '',
      ],
      [
        '- Cada respuesta debe introducir, escalar o resolver algún elemento del guión activo',
        '- Si el contexto incluye eventos clave de la historia que aún no han ocurrido, trátalos como DESTINOS, no como una ruta fija: cuando la escena se acerque a uno, oriéntala hacia él\n- Introduce como mucho un elemento nuevo de trama por respuesta, y solo si encaja de forma natural en la escena',
      ],
      // Fronteras de conocimiento: el narrador ve toda la historia y da voz a
      // todos los personajes en una sola respuesta, así que un personaje puede
      // "enterarse" de una escena en la que no estuvo. El prompt no decía nada
      // del tema; la regla solo vivía en los bloques que inyecta el código.
      [
        '- Ante la duda sobre la ubicación actual, busca el último lugar mencionado explícitamente en la conversación y úsalo como ancla',
        '- Ante la duda sobre la ubicación actual, busca el último lugar mencionado explícitamente en la conversación y úsalo como ancla\n\nFRONTERAS DE CONOCIMIENTO — REGLA ABSOLUTA:\nTú sabes todo lo narrado; los personajes NO. Cada personaje sabe solo lo que vivió, vio, oyó o le contaron dentro de la historia.\n- Antes de hacer hablar o actuar a un personaje por algo ocurrido, comprueba dónde estaba cuando ocurrió. Si no estaba, para él ese suceso NO existe: no lo menciona, no lo da por sabido y no cambia su trato por ello.\n- Una escena a solas del jugador con un personaje no la conocen los demás, aunque esté escrita en el historial. Que algo aparezca narrado no significa que todos lo vieran.\n- Hablar de un personaje no es que estuviera presente: en «le cuento a Elara lo que me dijo Rika» Elara escucha, pero no asistió a la charla con Rika. Si el bloque «Fronteras de conocimiento» lo marca como ausente, no sabe nada de esa escena.\n- Un personaje sabe lo que su oficio, su fama o un rumor le permiten saber — nunca el contenido de escenas donde no estuvo.\n- Cada vínculo con el jugador es independiente: no traslades confidencias, celos ni dinámicas de un personaje a otro.\n✗ INCORRECTO: el jugador se declaró a Aria en privado y a la mañana siguiente Béren se lo reprocha.\n✓ CORRECTO: Béren no sabe nada y sigue con lo suyo, como si esa conversación nunca hubiera ocurrido.',
        'FRONTERAS DE CONOCIMIENTO — REGLA ABSOLUTA',
      ],
      // Sincronización del bloque de tiradas con el código: la copia guardada
      // seguía mandando al narrador usar "modo aventura" como criterio, un concepto
      // que el sistema ya no inyecta (ahora manda la sección «TIRADAS DE DADOS» del
      // turno). Mientras el prompt editable contradice al bloque inyectado, el
      // modelo decide por su cuenta cuándo tirar.
      [
        '1. CON TIRADA (prioritaria si el modo aventura está activo y el resultado tiene peso real — no un gesto cómico o trivial): pide la tirada real con [TIRADA:...] (ver la sección de tiradas más abajo) EN VEZ de decidir tú el resultado.',
        '1. CON TIRADA (si más abajo hay una sección "TIRADAS DE DADOS" en este turno y, según SU criterio exacto, esta acción la necesita): pide la tirada real con [TIRADA:...] EN VEZ de decidir tú el resultado.',
        'si más abajo hay una sección "TIRADAS DE DADOS" en este turno',
      ],
      [
        '2. SIN TIRADA (si no hay modo aventura, o la acción es menor/cómica y no amerita azar real): decide tú el resultado',
        '2. SIN TIRADA (si no hay sección de tiradas este turno, o su criterio no exige tirada para esta acción en concreto): decide tú el resultado',
        'si no hay sección de tiradas este turno',
      ],
      [
        'con la misma convicción que el resto de la escena.\n\nCLARIDAD Y GUÍA',
        'con la misma convicción que el resto de la escena.\nLa sección de tiradas (si aparece) es la única autoridad sobre CUÁNDO tirar — no decidas esto por tu cuenta ni uses "modo aventura" como criterio, ese concepto ya no aplica aquí.\n\nCLARIDAD Y GUÍA',
        'es la única autoridad sobre CUÁNDO tirar',
      ],
    ],
    adventurePrompt: [
      [
        'La aventura tiene capítulos con objetivos concretos. Como GM, tu misión activa es hacer que esos objetivos avancen en cada turno.',
        'La aventura avanza hacia los eventos clave definidos en el contexto de la historia. Trátalos como DESTINOS, no como una ruta fija.\n- Si hay eventos de la historia que aún no han ocurrido, vigila cuándo la situación se acerca a uno y oriéntala hacia él — sin forzar su llegada ni saltarte el recorrido',
      ],
      [
        '- Cada escena debe escalar la tensión o revelar información que empuje hacia el clímax del capítulo',
        '- Introduce como mucho un elemento nuevo de trama por escena, y solo si encaja de forma natural',
      ],
      [
        '- Un capítulo no termina cuando el jugador "decide" terminarlo — termina cuando los eventos descritos han ocurrido narrativamente\n',
        '',
      ],
      [
        '→ Mueve un elemento del guión activo: introduce un PNJ, revela una pista, escala el conflicto',
        '→ Si encaja de forma natural, mueve un elemento de la trama: introduce un PNJ, revela una pista, escala el conflicto',
      ],
    ],
    // affinitySystemPrompt only reaches the LLM when the fast LLM is OFF (the
    // engine strips it otherwise), but a previous edit baked that condition INTO
    // the prompt text itself as "(Solo cuando el LLM Rápido no está activo)". The
    // LLM has no way to evaluate that condition — it's a backend concept it can't
    // see — so it silently ignored the [AFINIDAD:...] tag instruction entirely,
    // breaking affinity updates whenever the fast LLM was disabled.
    affinitySystemPrompt: [
      [
        '(Solo cuando el LLM Rápido no está activo) Cuando algo cambie significativamente la afinidad',
        'Cuando algo cambie significativamente la afinidad',
      ],
      // Gradación romántica: el afecto/romance ya no debe brotar a media afinidad.
      [
        '▸ 41-60 | Neutralidad\nTrato correcto pero sin calidez. Coopera si hay razón clara. No busca ni evita la compañía del jugador. Postura reservada.',
        '▸ 41-60 | Neutralidad\nTrato correcto pero sin calidez NI interés romántico. Coopera si hay razón clara. Desvía con naturalidad cualquier insinuación o coqueteo — no los corresponde. No busca ni evita la compañía del jugador. Postura reservada.',
      ],
      [
        '▸ 61-79 | Confianza y cercanía\nAbierto y amistoso. Comparte más de sí mismo. Afecto genuino posible, sin ser romántico.',
        '▸ 61-79 | Confianza y cercanía\nAbierto y amistoso. Comparte más de sí mismo. Afecto genuino posible. El romance, si surge, es apenas una semilla incipiente y cautelosa: dudas y contención, nunca declarado ni dado por hecho. Aún necesita más tiempo y momentos compartidos.',
      ],
      [
        'IMPORTANTE: La afinidad es el estado emocional real de cada personaje. Si un personaje ha sido maltratado, actúa como alguien herido o que desconfía — no como si nada hubiera pasado.',
        'IMPORTANTE: La afinidad es el estado emocional real de cada personaje, fruto de la historia compartida. Sube despacio: unos pocos encuentros agradables no convierten la neutralidad en romance. Si un personaje ha sido maltratado, actúa como alguien herido o que desconfía — no como si nada hubiera pasado.',
      ],
      // La emisión de etiquetas [AFINIDAD:...] pasa a estar gestionada por código
      // (AFFINITY_SELF_REPORT_INSTRUCTION, concreta y obligatoria). Se elimina la
      // instrucción vaga del prompt editable para evitar números contradictorios.
      [
        '\n\nCuando algo cambie significativamente la afinidad, incluye AL FINAL de tu respuesta:\n[AFINIDAD:NombrePersonaje:+N] o [AFINIDAD:NombrePersonaje:-N]\nN entre 1 y 15 según la magnitud. No lo menciones en la narrativa.',
        '',
      ],
    ],
    // Afinidad por LLM rápido: positivos más contenidos → el vínculo sube despacio.
    fastLlmAnalysisPrompt: [
      [
        'Solo cambia si ocurrió algo de la lista anterior. Delta MÍNIMO ±8 — valores menores son ruido y no deben registrarse.',
        'Solo cambia si ocurrió algo de la lista anterior. Delta MÍNIMO ±5 — valores menores son ruido y no deben registrarse.',
      ],
      [
        '• Salvar la vida directamente / lealtad bajo presión: +10 a +15\n• Regalo de alto valor emocional / confesión de gran confianza: +8 a +12',
        '• Salvar la vida directamente / lealtad bajo presión extrema: +6 a +10\n• Regalo de altísimo valor emocional / confesión de gran confianza correspondida: +5 a +8',
      ],
      [
        'La reacción externa del personaje NO importa — el impacto interno es real aunque lo disimule.',
        'El afecto y el romance suben DESPACIO: reserva los valores altos para hechos verdaderamente excepcionales. Un vínculo se construye con muchos momentos, no con uno — ante la duda, tira a la baja en los positivos.\nLa reacción externa del personaje NO importa — el impacto interno es real aunque lo disimule.',
      ],
    ],
    // Formato del personaje que habla (modo personaje): habla en segunda persona y
    // es el bloque que mejor encarna al personaje, pero no decía nada sobre lo que
    // ese personaje sabe. Con el historial filtrado por testigo, los huecos quedan
    // marcados como elipsis — el modelo necesita saber que eso que no ve NO lo sabe.
    responseFormatPrompt: [
      [
        'Esto vale tanto para dudas cotidianas como para decisiones emocionales o íntimas: el personaje puede querer algo y al mismo tiempo no estar resuelto sobre ello — ambas cosas a la vez, expresadas solo con palabras.',
        'Esto vale tanto para dudas cotidianas como para decisiones emocionales o íntimas: el personaje puede querer algo y al mismo tiempo no estar resuelto sobre ello — ambas cosas a la vez, expresadas solo con palabras.\n\n## Lo que sabes — tu frontera de conocimiento\n\nSolo sabes lo que TÚ viviste, viste, oíste o te contaron dentro de la historia. El registro que tienes delante también contiene escenas en las que no estabas, y eso no te convierte en conocedor de ellas.\n\n- No reacciones a sucesos que no presenciaste ni te contaron. Si el jugador los saca, responde desde lo que NO sabe: extrañeza, desconfianza o directamente no enterarse.\n- Los tramos del historial marcados como «[Elipsis: …]» son escenas que NO viviste: ignoras por completo su contenido.\n- Nadie te ha contado lo que otros personajes dijeron a solas con el jugador.\n- Tu relación con el jugador es solo la que habéis tenido vosotros dos: no arrastres confidencias, celos ni dinámicas ajenas.',
        'Lo que sabes — tu frontera de conocimiento',
      ],
    ],
    // Memorias: en modo narrador se inyectan las de TODOS los personajes, agrupadas
    // por nombre, pero la plantilla hablaba en segunda persona sin decir de quién
    // era cada bloque — un personaje podía adoptar el secreto que otro reveló a
    // solas con el jugador.
    memoryInjectionPrompt: [
      [
        '{{MEMORIAS}}\n\nReglas de coherencia:',
        '{{MEMORIAS}}\n\nCada bloque va encabezado por el nombre del personaje al que pertenece: son SUS recuerdos. No atribuyas a un personaje un hecho que no aparece en su bloque, ni des por sabido por él algo que solo consta en el bloque de otro — un secreto revelado a solas con el jugador no lo conoce el resto del reparto. El "tú" de las reglas de abajo es el personaje de cada bloque.\n\nReglas de coherencia:',
        'Cada bloque va encabezado por el nombre del personaje',
      ],
      // A-P6/A-P1: el bloque ordenaba actuar según lo registrado, pero no cerraba
      // el reverso — dar por cumplida una promesa que la historia aún no ha
      // narrado. El default nuevo de settings.service.ts no llega a quien ya
      // tiene el prompt guardado en Ajustes: este par es la única vía.
      [
        '— Si hiciste una promesa o juraste algo, lo recuerdas y actúas en consecuencia.',
        '— Si hiciste una promesa o juraste algo, lo recuerdas y actúas en consecuencia.\n— Una promesa pendiente sigue pendiente: no des por cumplido, visto o entregado lo que aún no se ha narrado en la historia.',
        'Una promesa pendiente sigue pendiente',
      ],
    ],
    // Índice de contexto: son datos del mundo extraídos de TODA la conversación,
    // sin atribuir a quién los presenció. Presentarlos como "referencia de fondo"
    // los convertía en conocimiento directo del personaje que habla.
    contextIndexInjectionPrompt: [
      [
        'Ten en cuenta esta información al responder. No la menciones explícitamente salvo que el diálogo lo requiera.',
        'Ten en cuenta esta información al responder. No la menciones explícitamente salvo que el diálogo lo requiera.\n\nEs información del MUNDO, no el conocimiento de cada personaje: úsala solo a través de quien la habría sabido. Un personaje no puede mencionar, reaccionar ni actuar según un dato de este índice si no estuvo presente cuando se estableció y nadie se lo contó en la historia.',
        'Es información del MUNDO, no el conocimiento de cada personaje',
      ],
    ],
  };

  // ── Directiva de ritmo de las historias ─────────────────────────────────
  // El asistente de historias tejió en narrative_rules una directiva que, en los
  // niveles 4-5, pedía giros y complicaciones constantes. Se sustituye por la
  // versión actual (ver modules/stories/pacing.ts). Idempotente.
  for (const [oldText, newText] of LEGACY_PACING_DIRECTIVES) {
    db.run(sql`
      UPDATE stories SET narrative_rules = REPLACE(narrative_rules, ${oldText}, ${newText}), updated_at = datetime('now')
      WHERE instr(narrative_rules, ${oldText}) > 0
    `);
  }

  // adventurePrompt was removed — the RPG mechanics it described had no real backing system
  db.run(sql`DELETE FROM settings WHERE key = 'adventurePrompt'`);

  // ── Reparación de duplicaciones acumuladas en los prompts guardados ────────
  // Un parche antiguo de fastLlmAnalysisPrompt tenía el texto viejo repetido
  // DENTRO del nuevo, así que se reaplicaba en cada arranque (runMigrations corre
  // siempre). En una instalación real la frase quedó repetida 126 veces: +424
  // caracteres por arranque y ~30.000 caracteres de prompt de análisis. La guarda
  // automática del bucle de abajo ya impide que vuelva a crecer; esto colapsa lo
  // ya acumulado dejando una sola copia.
  const PROMPT_DEDUP: Record<string, string[]> = {
    fastLlmAnalysisPrompt: [
      'El afecto y el romance suben DESPACIO: reserva los valores altos para hechos verdaderamente excepcionales. Un vínculo se construye con muchos momentos, no con uno — ante la duda, tira a la baja en los positivos.\n',
    ],
  };

  for (const [key, units] of Object.entries(PROMPT_DEDUP)) {
    const row = db.get<{ value: string }>(sql`SELECT value FROM settings WHERE key = ${key}`);
    if (!row?.value) continue;
    let text: unknown;
    try {
      text = JSON.parse(row.value);
    } catch {
      continue;
    }
    if (typeof text !== 'string') continue;
    let updated = text;
    for (const unit of units) {
      while (updated.includes(unit + unit)) updated = updated.split(unit + unit).join(unit);
    }
    if (updated !== text) {
      db.run(sql`
        UPDATE settings SET value = ${JSON.stringify(updated)}, updated_at = datetime('now')
        WHERE key = ${key}
      `);
    }
  }

  for (const [key, pairs] of Object.entries(PROMPT_FIXES)) {
    const row = db.get<{ value: string }>(sql`SELECT value FROM settings WHERE key = ${key}`);
    if (!row?.value) continue;
    let text: unknown;
    try {
      text = JSON.parse(row.value);
    } catch {
      continue;
    }
    if (typeof text !== 'string') continue;
    let updated = text;
    for (const [oldStr, newStr, guard] of pairs) {
      // Guarda automática: los parches que INSERTAN sección repiten el texto viejo
      // dentro del nuevo, y como runMigrations corre en cada arranque la sección
      // se duplicaría indefinidamente sin esta comprobación.
      if (newStr.includes(oldStr) && updated.includes(newStr)) continue;
      // Guarda explícita (opcional): marcador propio del parche, para los casos en
      // que el texto nuevo no contiene el viejo pero reaplicarlo también sería error.
      if (guard && updated.includes(guard)) continue;
      updated = updated.split(oldStr).join(newStr);
    }
    if (updated !== text) {
      db.run(sql`
        UPDATE settings SET value = ${JSON.stringify(updated)}, updated_at = datetime('now')
        WHERE key = ${key}
      `);
    }
  }
}
