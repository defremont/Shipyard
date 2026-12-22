import { FastifyInstance } from 'fastify';
import * as inbox from '../services/inboxService.js';
import { considerDemands } from '../services/queuePrep.js';

export async function inboxRoutes(app: FastifyInstance) {
  // The token never comes back to the client.
  app.get('/api/inbox', async () => inbox.getStatus());

  app.put<{ Body: { url?: string; token?: string } }>('/api/inbox', async (request, reply) => {
    const url = request.body?.url?.trim();
    const token = request.body?.token?.trim();
    if (!url || !token) return reply.status(400).send({ error: 'URL and token are required' });
    try {
      await inbox.configure(url, token);
    } catch (err: any) {
      return reply.status(400).send({ error: err.message });
    }
    try {
      // Saving is also the test: a wrong URL or token fails right here and
      // is not kept, so the card never says "connected" over a bad token.
      const result = await inbox.syncNow();
      return { ...(await inbox.getStatus()), created: result.created };
    } catch (err: any) {
      await inbox.disconnect();
      return reply.status(400).send({ error: err.message });
    }
  });

  // What the last syncs delivered, for the "landed on task #N" toast.
  app.get<{ Querystring: { since?: string } }>('/api/inbox/deliveries', async request => ({
    deliveries: inbox.getDeliveries(request.query.since),
  }));

  // Review the inbox's demands from inside Shipyard (the token stays here).
  const relayed = (fn: () => Promise<unknown>) => async (_request: unknown, reply: any) => {
    try {
      return await fn();
    } catch (err: any) {
      return reply.status(502).send({ error: err.message });
    }
  };
  app.get<{ Querystring: { summary?: string } }>('/api/inbox/review', (request, reply) =>
    relayed(async () => {
      const result = await inbox.review.list(request.query.summary === '1');
      if (Array.isArray(result?.demands)) void considerDemands(result.demands).catch(() => {});
      return result;
    })(request, reply));
  app.patch<{ Params: { id: string }; Body: Record<string, unknown> }>('/api/inbox/review/:id', (request, reply) => {
    // Only the fields the review edits; nothing else goes through.
    const allowed = ['title', 'description', 'priority', 'effort', 'projectId', 'milestoneId', 'kind', 'targetTaskId', 'doubts'];
    const body = Object.fromEntries(Object.entries(request.body || {}).filter(([k]) => allowed.includes(k)));
    return relayed(() => inbox.review.update(request.params.id, body))(request, reply);
  });
  app.post<{ Params: { id: string } }>('/api/inbox/review/:id/approve', (request, reply) =>
    relayed(() => inbox.review.approve(request.params.id))(request, reply));
  app.post<{ Params: { id: string } }>('/api/inbox/review/:id/discard', (request, reply) =>
    relayed(() => inbox.review.discard(request.params.id))(request, reply));

  // The queue: messages to clients, and what the portal asks and hands over.
  app.get('/api/inbox/queue', (request, reply) => relayed(() => inbox.queue.get())(request, reply));
  app.post<{ Body: Record<string, unknown> }>('/api/inbox/send', (request, reply) =>
    relayed(() => inbox.queue.post('send', request.body || {}))(request, reply));
  app.post<{ Params: { what: string }; Body: Record<string, unknown> }>('/api/inbox/queue/:what', async (request, reply) => {
    if (!['asks', 'deliveries'].includes(request.params.what)) return reply.status(404).send({ error: 'Not found' });
    return relayed(() => inbox.queue.post(request.params.what, request.body || {}))(request, reply);
  });
  app.post<{ Params: { what: string; id: string }; Body: Record<string, unknown> }>('/api/inbox/queue/:what/:id', async (request, reply) => {
    if (!['asks', 'deliveries', 'notices'].includes(request.params.what)) return reply.status(404).send({ error: 'Not found' });
    return relayed(() => inbox.queue.post(`${request.params.what}/${encodeURIComponent(request.params.id)}`, request.body || {}))(request, reply);
  });

  // The agent that investigated a client's question posts its answer here;
  // it goes on to the inbox from this side, where the token lives.
  app.post<{ Params: { demandId: string }; Body: { text?: string; evidence?: unknown } }>(
    '/api/inbox/questions/:demandId/answer',
    async (request, reply) => {
      const text = typeof request.body?.text === 'string' ? request.body.text.trim() : '';
      if (!text) return reply.status(400).send({ error: 'text is required' });
      const evidence = Array.isArray(request.body?.evidence)
        ? request.body.evidence.filter((e): e is string => typeof e === 'string' && !!e.trim()).slice(0, 20)
        : undefined;
      try {
        await inbox.answerQuestion(request.params.demandId, text.slice(0, 8000), evidence);
        return { ok: true };
      } catch (err: any) {
        return reply.status(err.statusCode || 502).send({ error: err.message });
      }
    },
  );

  // The window that opened (or could not open) the session for a client's run.
  app.post<{ Params: { actionId: string }; Body: { state?: string; error?: string } }>(
    '/api/inbox/portal-run/:actionId/result',
    async (request, reply) => {
      try {
        await inbox.reportPortalRun(request.params.actionId, request.body || {});
        return { ok: true };
      } catch (err: any) {
        return reply.status(err.statusCode || 500).send({ error: err.message });
      }
    },
  );

  app.delete('/api/inbox', async () => {
    await inbox.disconnect();
    return inbox.getStatus();
  });

  app.post('/api/inbox/sync', async (_request, reply) => {
    try {
      const result = await inbox.syncNow();
      return { ...(await inbox.getStatus()), created: result.created };
    } catch (err: any) {
      return reply.status(400).send({ error: err.message });
    }
  });
}
