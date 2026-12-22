import { FastifyInstance } from 'fastify';
import { getMarks, setMarks } from '../services/queueStore.js';
import { configurePrep, getPrep, prepareNow, type PrepDemand } from '../services/queuePrep.js';

/** The queue page: what was put off or is waiting for the client, and the reading done ahead. */
export async function queueRoutes(app: FastifyInstance) {
  app.get('/api/queue/marks', async () => ({ marks: await getMarks() }));

  app.post<{ Body: { changes?: { key: string; snoozedUntil?: string | null; askedAt?: string | null }[] } }>('/api/queue/marks', async (request, reply) => {
    const changes = request.body?.changes;
    if (!Array.isArray(changes) || changes.some(c => typeof c?.key !== 'string')) return reply.status(400).send({ error: 'changes is required' });
    return { marks: await setMarks(changes.slice(0, 200)) };
  });

  app.get('/api/queue/prep', async () => getPrep());
  app.patch<{ Body: { auto?: boolean; dailyCap?: number } }>('/api/queue/prep', async request => configurePrep(request.body || {}));
  app.post<{ Body: { demand?: PrepDemand } }>('/api/queue/prep', async (request, reply) => {
    const d = request.body?.demand;
    if (!d?.id || typeof d.title !== 'string' || !Array.isArray(d.doubts) || !Array.isArray(d.messages)) return reply.status(400).send({ error: 'demand is required' });
    try {
      await prepareNow(d);
      return { ok: true };
    } catch (err: any) {
      return reply.status(400).send({ error: err.message });
    }
  });
}
