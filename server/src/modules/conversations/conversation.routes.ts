import type { FastifyPluginAsync } from 'fastify';
import { z } from 'zod';
import { sql } from 'drizzle-orm';
import { ConversationService } from './conversation.service.js';
import { ConversationRepository } from './conversation.repository.js';
import { MessageRepository } from '../messages/message.repository.js';
import { createConversationSchema, updateConversationSchema, partyStateSchema, playerSheetSchema } from './conversation.schema.js';
import { ValidationError, NotFoundError } from '../../shared/errors.js';
import { getDb } from '../../db/index.js';
import { exportConversation, importConversation, type ChatPackage } from '../chat-transfer/chat-transfer.service.js';

const service = new ConversationService();
const convRepo = new ConversationRepository();
const msgRepo  = new MessageRepository();

export const conversationRoutes: FastifyPluginAsync = async (app) => {
  app.get('/', async (req) => {
    const { archived, search, characterId, storyId, filterUserId } =
      req.query as { archived?: string; search?: string; characterId?: string; storyId?: string; filterUserId?: string };
    const { userId, role } = (req as any).authUser ?? {};
    const isAdmin = role === 'admin';
    return {
      success: true,
      data: service.list({
        includeArchived: archived === 'true',
        userId,
        isAdmin,
        search,
        characterId,
        storyId,
        filterUserId: isAdmin ? filterUserId : undefined,
      }),
    };
  });

  app.get<{ Params: { id: string } }>('/:id', async (req) => {
    return { success: true, data: service.get(req.params.id) };
  });

  app.post('/', async (req, reply) => {
    const result = createConversationSchema.safeParse(req.body);
    if (!result.success) throw new ValidationError(result.error.issues[0].message);
    const { userId } = (req as any).authUser ?? {};
    return reply.status(201).send({ success: true, data: service.create(result.data, userId) });
  });

  app.patch<{ Params: { id: string } }>('/:id', async (req) => {
    const result = updateConversationSchema.safeParse(req.body);
    if (!result.success) throw new ValidationError(result.error.issues[0].message);
    return { success: true, data: service.update(req.params.id, result.data) };
  });

  app.delete<{ Params: { id: string } }>('/:id', async (req, reply) => {
    service.delete(req.params.id);
    return reply.status(204).send();
  });

  // GET /api/conversations/:id/export — paquete portable (chat + personajes +
  // historias + imágenes) para restaurar en otra instancia.
  app.get<{ Params: { id: string } }>('/:id/export', async (req, reply) => {
    const { userId, role } = (req as any).authUser ?? {};
    const { includeImages } = req.query as { includeImages?: string };
    const pkg = exportConversation(req.params.id, { userId, role }, includeImages !== 'false');
    return reply.send({ success: true, data: pkg });
  });

  // POST /api/conversations/import — restaura un paquete (aditivo). Personajes e
  // historias existentes se sobreescriben con lo importado; la conversación se
  // crea con id nuevo, propiedad del importador.
  app.post('/import', async (req, reply) => {
    const { userId } = (req as any).authUser ?? {};
    const created = importConversation(req.body as ChatPackage, userId ?? null);
    return reply.status(201).send({ success: true, data: created });
  });

  // POST /api/conversations/:id/summarize — fuerza actualización manual del resumen
  app.post<{ Params: { id: string } }>('/:id/summarize', async (req, reply) => {
    const updated = await service.triggerSummaryUpdate(req.params.id);
    return reply.send({ success: true, data: updated });
  });

  // POST /api/conversations/:id/death-rewind — "Regresar a un punto del pasado"
  // tras la muerte del jugador (modo Regreso después de la muerte). Borra la
  // línea temporal condenada y deja el bucle en 'looping'.
  app.post<{ Params: { id: string } }>('/:id/death-rewind', async (req, reply) => {
    const { performDeathRewind } = await import('../../core/conversation/engine.js');
    const result = await performDeathRewind(req.params.id);
    return reply.send({ success: true, data: result });
  });

  // POST /api/conversations/:id/death-clear — cierra el bucle de muerte
  // manualmente (darlo por superado / abandonarlo).
  app.post<{ Params: { id: string } }>('/:id/death-clear', async (req, reply) => {
    const { clearDeathLoop } = await import('../../core/conversation/engine.js');
    return reply.send({ success: true, data: clearDeathLoop(req.params.id) });
  });

  // PATCH /api/conversations/:id/location — set / clear the current scene location
  app.patch<{ Params: { id: string } }>('/:id/location', async (req, reply) => {
    const result = z.object({ location: z.string().max(300).nullable() }).safeParse(req.body);
    if (!result.success) throw new ValidationError(result.error.issues[0].message);
    const conv = convRepo.findById(req.params.id);
    if (!conv) throw new NotFoundError('Conversation', req.params.id);
    convRepo.updateLocation(req.params.id, result.data.location);
    return reply.send({ success: true, data: { location: result.data.location } });
  });

  // PATCH /api/conversations/:id/party-state — persist HP/energía/inventario del grupo (BattleModal)
  app.patch<{ Params: { id: string } }>('/:id/party-state', async (req, reply) => {
    const result = partyStateSchema.safeParse(req.body);
    if (!result.success) throw new ValidationError(result.error.issues[0].message);
    const conv = convRepo.findById(req.params.id);
    if (!conv) throw new NotFoundError('Conversation', req.params.id);

    const meta = (conv.metadata ?? {}) as Record<string, unknown>;
    const updated = convRepo.update(req.params.id, {
      metadata: { ...meta, partyState: result.data },
    });
    return reply.send({ success: true, data: updated });
  });

  // PATCH /api/conversations/:id/player-sheet — ficha RPG del jugador para esta
  // conversación (clase, nivel, habilidades, inventario...). Vive en metadata,
  // igual que partyState — el HP en vivo sigue siendo partyState, no esto.
  app.patch<{ Params: { id: string } }>('/:id/player-sheet', async (req, reply) => {
    const result = playerSheetSchema.safeParse(req.body);
    if (!result.success) throw new ValidationError(result.error.issues[0].message);
    const conv = convRepo.findById(req.params.id);
    if (!conv) throw new NotFoundError('Conversation', req.params.id);

    const meta = (conv.metadata ?? {}) as Record<string, unknown>;
    const updated = convRepo.update(req.params.id, {
      metadata: { ...meta, playerSheet: result.data },
    });
    return reply.send({ success: true, data: updated });
  });

  // PATCH /api/conversations/:id/dice-difficulty — cuántas acciones del jugador
  // se resuelven con un d20 en ESTA conversación (0-3). Vive en metadata, junto
  // a playerSheet: es una preferencia de mesa por partida, no del usuario.
  app.patch<{ Params: { id: string } }>('/:id/dice-difficulty', async (req, reply) => {
    const result = z.object({ diceDifficulty: z.number().int().min(0).max(3) }).safeParse(req.body);
    if (!result.success) throw new ValidationError(result.error.issues[0].message);
    const conv = convRepo.findById(req.params.id);
    if (!conv) throw new NotFoundError('Conversation', req.params.id);

    const meta = (conv.metadata ?? {}) as Record<string, unknown>;
    const updated = convRepo.update(req.params.id, {
      metadata: { ...meta, diceDifficulty: result.data.diceDifficulty },
    });
    return reply.send({ success: true, data: updated });
  });

  // PATCH /api/conversations/:id/affinity-difficulty — cuánta resistencia opone
  // el personaje al contacto físico NO consentido en ESTA conversación (0-4:
  // Muy difícil → Muy fácil). Vive en metadata, junto a diceDifficulty: cada
  // nivel lleva su propia directiva en el reglamento de intimidad y no cambia la
  // afinidad ni la ficha del personaje.
  app.patch<{ Params: { id: string } }>('/:id/affinity-difficulty', async (req, reply) => {
    const result = z.object({ affinityDifficulty: z.number().int().min(0).max(4) }).safeParse(req.body);
    if (!result.success) throw new ValidationError(result.error.issues[0].message);
    const conv = convRepo.findById(req.params.id);
    if (!conv) throw new NotFoundError('Conversation', req.params.id);

    const meta = (conv.metadata ?? {}) as Record<string, unknown>;
    const updated = convRepo.update(req.params.id, {
      metadata: { ...meta, affinityDifficulty: result.data.affinityDifficulty },
    });
    return reply.send({ success: true, data: updated });
  });

  // PATCH /api/conversations/:id/imagination — cuánta imaginación pone el modelo en
  // ESTA conversación RPG (0-3: Sobria → Desatada). Vive en metadata.
  app.patch<{ Params: { id: string } }>('/:id/imagination', async (req, reply) => {
    const result = z.object({ imagination: z.number().int().min(0).max(3) }).safeParse(req.body);
    if (!result.success) throw new ValidationError(result.error.issues[0].message);
    const conv = convRepo.findById(req.params.id);
    if (!conv) throw new NotFoundError('Conversation', req.params.id);

    const updated = convRepo.update(req.params.id, {
      metadata: { ...(conv.metadata ?? {}), imagination: result.data.imagination },
    });
    return reply.send({ success: true, data: updated });
  });

  // PATCH /api/conversations/:id/characters/:charId/affinity
  app.patch<{ Params: { id: string; charId: string } }>(
    '/:id/characters/:charId/affinity',
    async (req, reply) => {
      const { id, charId } = req.params;
      const result = z.object({ affinity: z.number().int().min(1).max(100) }).safeParse(req.body);
      if (!result.success) throw new ValidationError(result.error.issues[0].message);
      const conv = convRepo.findById(id);
      if (!conv) throw new NotFoundError('Conversation', id);
      convRepo.updateCharacterAffinity(id, charId, result.data.affinity);
      return reply.send({ success: true, data: { affinity: result.data.affinity } });
    }
  );

  // GET /api/conversations/stats — global + per-conversation token stats
  // Query params: filterUserId (admin only) — restrict results to a single user
  app.get('/stats', async (req, reply) => {
    const { userId, role } = (req as any).authUser ?? {};
    const isAdmin = role === 'admin';
    const { filterUserId } = req.query as { filterUserId?: string };

    // Single SQL query: conversations + user display name, filtered at DB level
    // Admin sees all (optionally filtered); non-admin sees only their own
    const db = getDb();
    type RawConvRow = {
      id: string; title: string; token_count: number; message_count: number;
      updated_at: string; is_archived: number; user_id: string | null; display_name: string | null;
      metadata: string;
    };

    const COLS = sql`c.id, c.title, c.token_count, c.message_count, c.updated_at, c.is_archived, c.user_id, u.display_name, c.metadata`;
    const FROM  = sql`FROM conversations c LEFT JOIN users u ON c.user_id = u.id`;

    let rawRows: RawConvRow[];
    if (isAdmin && filterUserId) {
      rawRows = db.all<RawConvRow>(sql`SELECT ${COLS} ${FROM} WHERE c.user_id = ${filterUserId} ORDER BY c.updated_at DESC`);
    } else if (isAdmin) {
      rawRows = db.all<RawConvRow>(sql`SELECT ${COLS} ${FROM} ORDER BY c.updated_at DESC`);
    } else {
      rawRows = db.all<RawConvRow>(sql`SELECT ${COLS} ${FROM} WHERE c.user_id = ${userId ?? ''} ORDER BY c.updated_at DESC`);
    }

    // Enrich with cached token sum from messages metadata + background usage
    const convRows = rawRows.map((row) => {
      const messages = msgRepo.findByConversation(row.id);
      let cachedTokens = 0;
      for (const m of messages) {
        if (m.role !== 'assistant') continue;
        const meta = m.metadata as Record<string, unknown> | null;
        if (meta?.cachedTokens && typeof meta.cachedTokens === 'number') {
          cachedTokens += meta.cachedTokens;
        }
      }
      // Tokens de llamadas en segundo plano (director de escena, resúmenes...):
      // acumulados en conversation.metadata.bgTokens. Coste real, nada oculto.
      let bgTokens = 0, bgCached = 0, bgCalls = 0;
      try {
        const meta = JSON.parse(row.metadata || '{}') as { bgTokens?: { prompt?: number; completion?: number; cached?: number; calls?: number } };
        if (meta.bgTokens) {
          bgTokens = (meta.bgTokens.prompt ?? 0) + (meta.bgTokens.completion ?? 0);
          bgCached = meta.bgTokens.cached ?? 0;
          bgCalls  = meta.bgTokens.calls  ?? 0;
        }
      } catch { /* metadata corrupto: se ignora */ }
      return {
        id:           row.id,
        title:        row.title,
        tokens:       row.token_count,
        messages:     row.message_count,
        cachedTokens,
        bgTokens,
        bgCached,
        bgCalls,
        updatedAt:    row.updated_at,
        isArchived:   Boolean(row.is_archived),
        userName:     row.display_name ?? null,
      };
    });

    // Global totals (reflect active filter)
    const global = {
      totalTokens:        convRows.reduce((s, r) => s + r.tokens,       0),
      totalMessages:      convRows.reduce((s, r) => s + r.messages,     0),
      totalConversations: convRows.length,
      cachedTokens:       convRows.reduce((s, r) => s + r.cachedTokens, 0),
      bgTokens:           convRows.reduce((s, r) => s + r.bgTokens,     0),
      bgCached:           convRows.reduce((s, r) => s + r.bgCached,     0),
      bgCalls:            convRows.reduce((s, r) => s + r.bgCalls,      0),
    };

    return reply.send({ success: true, data: { global, conversations: convRows } });
  });
};
