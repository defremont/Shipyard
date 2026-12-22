import Fastify from 'fastify';
import cors from '@fastify/cors';
import fastifyStatic from '@fastify/static';
import websocket from '@fastify/websocket';
import { resolve } from 'path';
import { projectRoutes } from './routes/projects.js';
import { taskRoutes } from './routes/tasks.js';
import { gitRoutes } from './routes/git.js';
import { terminalRoutes } from './routes/terminals.js';
import { terminalWsRoutes } from './routes/terminalWs.js';
import { settingsRoutes } from './routes/settings.js';
import { agentRoutes } from './routes/agents.js';
import { syncRoutes } from './routes/sync.js';
import { claudeRoutes } from './routes/claude.js';
import { aiRoutes } from './routes/ai.js';
import { mcpRoutes } from './routes/mcp.js';
import { fileRoutes } from './routes/files.js';
import { logRoutes } from './routes/logs.js';
import { reportRoutes } from './routes/reports.js';
import { worktreeRoutes } from './routes/worktrees.js';
import { deployRoutes } from './routes/deploy.js';
import { cloudRoutes } from './routes/cloud.js';
import { inboxRoutes } from './routes/inbox.js';
import { queueRoutes } from './routes/queue.js';
import { initProjectDiscovery } from './services/projectDiscovery.js';
import { loadSettings } from './services/settingsStore.js';
import { startWorktreeCleanup } from './services/worktreeService.js';
import { initCloudSync } from './services/cloud/cloudSync.js';
import { startInboxSync } from './services/inboxService.js';
import { isAvailable as isTerminalAvailable } from './services/terminalService.js';
import { getCliStatus as isClaudeCliAvailable } from './services/claudeCliService.js';
import { isLoopbackHost, localOrigins, rejectionReason } from './services/localAccess.js';
import * as log from './services/logService.js';

// Read config from env (set by Electron) or use defaults
const PORT = parseInt(process.env.SHIPYARD_PORT || '5420', 10);
const HOST = process.env.SHIPYARD_HOST || '127.0.0.1';
const STATIC_DIR = process.env.SHIPYARD_STATIC_DIR || '';
const IS_ELECTRON = !!process.env.SHIPYARD_ELECTRON;

// The API opens terminals and has no login: on a network interface, anyone on
// the same Wi-Fi could run commands here.
if (!isLoopbackHost(HOST)) {
  console.error(`Refusing to listen on ${HOST}: Shipyard has no login and must stay on this machine. Use 127.0.0.1.`);
  process.exit(1);
}

const app = Fastify({ logger: !IS_ELECTRON });

const origins = localOrigins(PORT);

// Registered before the routes and before CORS, so it also covers preflights
// and WebSocket upgrades.
app.addHook('onRequest', async (request, reply) => {
  const reason = rejectionReason(request.method, request.headers, origins);
  if (!reason) return;
  log.warn('server', `Blocked request: ${reason}`, `${request.method} ${request.url} from ${request.headers.origin || request.headers.host}`);
  return reply.status(403).send({ error: 'Forbidden' });
});

await app.register(cors, { origin: origins, credentials: true });
await app.register(websocket);

// Support form-encoded bodies (for OAuth consent form)
app.addContentTypeParser('application/x-www-form-urlencoded', { parseAs: 'string' }, (req, body, done) => {
  const params = new URLSearchParams(body as string);
  const result: Record<string, string> = {};
  for (const [key, value] of params) {
    result[key] = value;
  }
  done(null, result);
});

// In production (Electron), serve the built client as static files
if (STATIC_DIR) {
  const staticRoot = resolve(STATIC_DIR);
  console.log(`Registering static files from: ${staticRoot}`);
  try {
    await app.register(fastifyStatic, {
      root: staticRoot,
      prefix: '/',
      wildcard: false,
    });
    console.log('Static file serving registered successfully');
  } catch (err) {
    console.error('Failed to register static files:', err);
  }
} else {
  console.log('No STATIC_DIR set, skipping static file serving');
}

await app.register(projectRoutes);
await app.register(taskRoutes);
await app.register(gitRoutes);
await app.register(terminalRoutes);
await app.register(terminalWsRoutes);
await app.register(settingsRoutes);
await app.register(agentRoutes);
await app.register(syncRoutes);
await app.register(claudeRoutes);
await app.register(aiRoutes);
await app.register(mcpRoutes);
await app.register(fileRoutes);
await app.register(logRoutes);
await app.register(reportRoutes);
await app.register(worktreeRoutes);
await app.register(deployRoutes);
await app.register(cloudRoutes);
await app.register(inboxRoutes);
await app.register(queueRoutes);

// SPA fallback: serve index.html for all non-API, non-WS routes
if (STATIC_DIR) {
  app.setNotFoundHandler(async (_req, reply) => {
    return reply.sendFile('index.html');
  });
}

await log.initLogs();
await loadSettings();
await initProjectDiscovery();
startWorktreeCleanup();
void initCloudSync();
startInboxSync();

try {
  await app.listen({ port: PORT, host: HOST });
  const termOk = isTerminalAvailable();
  const cliOk = await isClaudeCliAvailable();

  log.info('server', `Server started on http://${HOST}:${PORT}`);
  log.info('server', `Terminal integration: ${termOk ? 'available' : 'disabled (node-pty not found)'}`);
  log.info('server', `Claude CLI: ${cliOk ? 'available (subscription)' : 'not found'}`);
  if (IS_ELECTRON) log.info('server', 'Mode: Electron embedded');

  console.log(`Shipyard server running on http://${HOST}:${PORT}`);
  console.log(`Terminal integration: ${termOk ? 'available' : 'disabled (node-pty not found)'}`);
  console.log(`Claude CLI: ${cliOk ? 'available (subscription)' : 'not found'}`);
  console.log(`Claude API: check /api/claude/status`);
  console.log(`MCP Server: endpoint at /mcp (configure in Settings)`);
  if (IS_ELECTRON) console.log('Mode: Electron embedded');
  if (STATIC_DIR) console.log(`Serving static files from: ${STATIC_DIR}`);
} catch (err: any) {
  if (err?.code === 'EADDRINUSE') {
    log.error('server', `Port ${PORT} is already in use`, err.message);
    console.error(`Port ${PORT} is already in use. Is another instance running?`);
  } else {
    log.error('server', 'Failed to start server', err?.message || String(err));
    console.error('Failed to start server:', err);
  }
  process.exit(1);
}
