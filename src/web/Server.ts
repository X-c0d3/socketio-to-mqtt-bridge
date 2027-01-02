import { EventEmitter } from 'events';
import fs from 'fs';
import { ServerResponse } from 'http';
import cookie from '@fastify/cookie';
import fastifyStatic from '@fastify/static';
import Fastify, { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { changeConnections, CONNECTION_KEYS, viewConnections, withDefaults } from '../services/Connections';
import { bangkokDate, billMonth } from '../services/ElectricityBill';
import { SettingsStore } from '../services/SettingsStore';
import { CAR_COMMANDS, CarCommand } from '../types/CarCommand';
import { CONNECTION_TESTS, ConnectionKey, Connections, ConnectionTest, ConnectionTestResult } from '../types/Connections';
import { Places } from '../types/Places';
import { Settings, Utility } from '../types/Settings';
import { LogBuffer, LogEntry } from '../util/LogBuffer';
import { Auth } from './Auth';
import { FtRate } from '../types/FtRate';
import { HolidayList } from '../types/HolidayList';
import { hashPassword, MIN_PASSWORD_LENGTH } from '../util/PasswordHash';
import { describeError } from '../util/SafeError';

const COOKIE_NAME = 'mqtt_bridge_session';
const MAX_STREAMS = 20;
const MAX_STREAM_BACKLOG_BYTES = 1024 * 1024;
const HEARTBEAT_MS = 20000;

export interface WebServerOptions {
  staticDir: string;
  settings: SettingsStore;
  logs: LogBuffer;
  statusEvents: EventEmitter;
  getStatus: () => object;
  getHistory: () => object[];
  getEnergy: () => object;
  getFtRate: (utility: Utility, month: string) => Promise<FtRate | null>; // from the utility's page; null when it cannot be read
  getHolidays: () => Promise<HolidayList | null>; // the same
  onSettingsChanged: (before: Settings, after: Settings, ftFrom: string | null) => void;
  onPlacesChanged: (places: unknown) => Places; // throws when they are invalid
  onConnectionsChanged: (changed: ConnectionKey[]) => void;
  testConnection: (test: ConnectionTest, values: Partial<Connections>) => Promise<ConnectionTestResult>; // tries them, saves nothing
  onChargeRequest: () => void;
  onCarCommand: (command: CarCommand) => Promise<string | null>; // an error, or null
}

const isSameOrigin = (request: FastifyRequest): boolean => {
  const { origin, host } = request.headers;
  if (!origin) return true; // non-browser client
  try {
    return new URL(origin).host === host;
  } catch {
    return false;
  }
};

// Without a login, a public website could reach the bridge by pointing its own domain at a local
// address (DNS rebinding). Accept only names that cannot be public domains.
const isLocalHost = (host: string | undefined): boolean => {
  const name = (host ?? '').replace(/:\d+$/, '').toLowerCase();
  return /^\d+\.\d+\.\d+\.\d+$/.test(name) || /^\[[\da-f:.]+\]$/.test(name) || /^[\w-]+(\.(local|lan|home|internal|home\.arpa))?$/.test(name);
};

export const createWebServer = async (options: WebServerOptions): Promise<FastifyInstance> => {
  const { settings, logs, statusEvents } = options;
  const auth = new Auth(() => settings.getConnections()?.webPasswordHash ?? '');
  const getStatus = () => ({ ...options.getStatus(), loginRequired: auth.isEnabled() });
  const isAllowed = (token: string) => !auth.isEnabled() || auth.isValid(token);
  const streams = new Map<ServerResponse, string>();
  const app = Fastify({ bodyLimit: 16 * 1024, forceCloseConnections: true });
  app.removeContentTypeParser('text/plain');
  await app.register(cookie);

  const tokenOf = (request: FastifyRequest): string => request.cookies[COOKIE_NAME] ?? '';

  app.addHook('onRequest', async (request, reply) => {
    reply.headers({
      'Content-Security-Policy': "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: https://server.arcgisonline.com; frame-ancestors 'none'; base-uri 'none'; form-action 'self'",
      'X-Content-Type-Options': 'nosniff',
      'Referrer-Policy': 'no-referrer',
    });
    if (!auth.isEnabled() && !isLocalHost(request.headers.host)) {
      return reply.code(403).send({ error: 'Open this page by IP address or local name, or set a password in the settings' });
    }
    if (!request.url.startsWith('/api/')) return;
    reply.header('Cache-Control', 'no-store');
    if (request.method !== 'GET' && !isSameOrigin(request)) {
      return reply.code(403).send({ error: 'Cross-origin request refused' });
    }
  });

  // Not marked Secure: the page is served over plain HTTP on the local network.
  const setSession = (reply: FastifyReply, token: string): void => {
    void reply.setCookie(COOKIE_NAME, token, { httpOnly: true, sameSite: 'strict', path: '/', maxAge: 7 * 24 * 3600 });
  };

  // Applied to the matched route, so unusual URL spellings cannot bypass it.
  const requireLogin = async (request: FastifyRequest, reply: any) => {
    if (!isAllowed(tokenOf(request))) return reply.code(401).send({ error: 'Login required' });
  };

  app.post<{ Body: { password: string } }>('/api/login', {
    schema: { body: { type: 'object', required: ['password'], properties: { password: { type: 'string', maxLength: 200 } } } },
  }, async (request, reply) => {
    if (!auth.isEnabled()) return { ok: true };
    const result = auth.login(request.body.password, request.ip);
    if ('error' in result) {
      console.warn(`⚠️ Web login failed from ${request.ip}`);
      return reply.code(result.error === 'locked' ? 429 : 401).send({ error: result.error });
    }
    setSession(reply, result.token);
    return { ok: true };
  });

  // Sets the first password, or changes it with the present one. An empty one turns the login off.
  app.post<{ Body: { password: string; current?: string } }>('/api/password', {
    preHandler: requireLogin,
    schema: { body: { type: 'object', required: ['password'], properties: { password: { type: 'string', maxLength: 200 }, current: { type: 'string', maxLength: 200 } } } },
  }, async (request, reply) => {
    const { password, current = '' } = request.body;
    if (password && password.length < MIN_PASSWORD_LENGTH) return reply.code(400).send({ error: `Use at least ${MIN_PASSWORD_LENGTH} characters` });
    if (auth.isEnabled()) {
      const check = auth.login(current, request.ip);
      if ('error' in check) return reply.code(check.error === 'locked' ? 429 : 403).send({ error: check.error });
    }
    try {
      const { webPasswordHash: _old, ...others } = settings.getConnections() ?? {};
      settings.saveConnections(password ? { ...others, webPasswordHash: hashPassword(password) } : others);
    } catch (error: unknown) {
      return reply.code(400).send({ error: (error as Error).message });
    }
    auth.clear();
    if (password) {
      const session = auth.login(password, request.ip);
      if ('token' in session) setSession(reply, session.token);
    }
    console.log(password ? 'The web password was changed' : 'The web password was removed; the page needs no login');
    statusEvents.emit('change');
    return { ok: true };
  });

  // The page may have no password, by user decision; secrets are therefore never sent back.
  app.get('/api/connections', { preHandler: requireLogin }, async () => viewConnections(settings.getConnections() ?? {}));

  app.patch('/api/connections', { preHandler: requireLogin }, async (request, reply) => {
    try {
      const before = settings.getConnections() ?? {};
      const after = changeConnections(before, request.body);
      settings.saveConnections(after);
      const changed = CONNECTION_KEYS.filter((key) => before[key] !== after[key]);
      if (changed.length) console.log('Connections changed from the web:', changed.join(', ')); // names only
      options.onConnectionsChanged(changed);
      statusEvents.emit('change');
      return viewConnections(after);
    } catch (error: unknown) {
      return reply.code(400).send({ error: (error as Error).message });
    }
  });

  app.post<{ Body: { test: ConnectionTest; values: unknown } }>('/api/connections/test', {
    preHandler: requireLogin,
    schema: { body: { type: 'object', required: ['test', 'values'], properties: { test: { type: 'string', enum: [...CONNECTION_TESTS] }, values: { type: 'object' } } } },
  }, async (request, reply) => {
    try {
      const values = withDefaults(changeConnections(settings.getConnections() ?? {}, request.body.values));
      return await options.testConnection(request.body.test, values);
    } catch (error: unknown) {
      return reply.code(400).send({ error: (error as Error).message });
    }
  });

  app.post('/api/logout', { preHandler: requireLogin }, async (request, reply) => {
    const token = tokenOf(request);
    auth.logout(token);
    for (const [stream, owner] of streams) if (owner === token) stream.destroy();
    reply.clearCookie(COOKIE_NAME, { path: '/' });
    return { ok: true };
  });

  app.get('/api/status', { preHandler: requireLogin }, async () => getStatus());

  app.get('/api/history', { preHandler: requireLogin }, async () => options.getHistory());

  app.get('/api/energy', { preHandler: requireLogin }, async () => options.getEnergy());

  // Only reads; the user saves the rate with the other settings.
  app.get('/api/ft-rate', { preHandler: requireLogin }, async (request, reply) => {
    // The page names the utility, because the choice may not be saved yet.
    const { billingDay, utility: saved } = settings.get();
    const asked = (request.query as { utility?: unknown }).utility;
    const utility: Utility = asked === 'pea' || asked === 'mea' ? asked : saved;
    const name = utility.toUpperCase();
    try {
      const rate = await options.getFtRate(utility, billMonth(bangkokDate(Date.now()), billingDay));
      return rate ?? reply.code(502).send({ error: `The ${name} page has changed; enter the Ft by hand` });
    } catch (error: unknown) {
      console.warn(`⚠️ Could not read the Ft from ${name}:`, describeError(error));
      return reply.code(502).send({ error: `Cannot reach the ${name} website` });
    }
  });

  // Only reads, like the Ft.
  app.get('/api/holidays', { preHandler: requireLogin }, async (_request, reply) => {
    try {
      const list = await options.getHolidays();
      return list ?? reply.code(502).send({ error: 'The MEA page has changed; enter the days by hand' });
    } catch (error: unknown) {
      console.warn('⚠️ Could not read the holidays from MEA:', describeError(error));
      return reply.code(502).send({ error: 'Cannot reach the MEA website' });
    }
  });

  app.delete('/api/logs', { preHandler: requireLogin }, async () => {
    logs.clear();
    return { ok: true };
  });

  // ftFrom (YYYY-MM) is the first month of a new Ft; it is not a setting.
  app.patch<{ Body: Partial<Settings> & { ftFrom?: unknown } }>('/api/settings', { preHandler: requireLogin }, async (request, reply) => {
    if (typeof request.body !== 'object' || request.body === null || Array.isArray(request.body)) {
      return reply.code(400).send({ error: 'Expected a JSON object' });
    }
    const { ftFrom, ...patch } = request.body;
    if (ftFrom !== undefined && !(typeof ftFrom === 'string' && /^\d{4}-(0[1-9]|1[0-2])$/.test(ftFrom))) {
      return reply.code(400).send({ error: 'invalid value for "ftFrom"' });
    }
    try {
      const before = settings.get();
      const saved = settings.update(patch);
      options.onSettingsChanged(before, saved, ftFrom ?? null);
      if ('chargeMode' in patch || 'bypassAmps' in patch) options.onChargeRequest();
      console.log('Settings changed from the web:', JSON.stringify(patch));
      statusEvents.emit('change');
      return saved;
    } catch (error: unknown) {
      return reply.code(400).send({ error: (error as Error).message });
    }
  });

  app.put('/api/places', { preHandler: requireLogin }, async (request, reply) => {
    try {
      const saved = options.onPlacesChanged(request.body);
      // Names only: the logs need no coordinates.
      console.log(`Places changed from the web: ${saved.list.length}; distance from ${saved.list[saved.active].name}, solar home ${saved.list[saved.solar].name}`);
      statusEvents.emit('change');
      return saved;
    } catch (error: unknown) {
      return reply.code(400).send({ error: (error as Error).message });
    }
  });

  app.post<{ Body: { command: CarCommand } }>('/api/car-command', {
    preHandler: requireLogin,
    schema: { body: { type: 'object', required: ['command'], properties: { command: { type: 'string', enum: [...CAR_COMMANDS] } } } },
  }, async (request, reply) => {
    const { command } = request.body;
    console.log(`Car command from the web: ${command}`);
    const error = await options.onCarCommand(command);
    statusEvents.emit('change');
    return error ? reply.code(409).send({ error }) : { ok: true };
  });

  app.get('/api/events', { preHandler: requireLogin }, async (request, reply) => {
    if (streams.size >= MAX_STREAMS) return reply.code(503).send({ error: 'Too many open pages' });

    const token = tokenOf(request);
    const after = Number(request.headers['last-event-id'] ?? 0) || 0;
    reply.hijack();
    const stream = reply.raw;
    stream.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-store', 'X-Accel-Buffering': 'no' });
    streams.set(stream, token);

    const write = (chunk: string) => {
      // Drop clients that stopped reading instead of buffering without limit.
      if (stream.writableLength > MAX_STREAM_BACKLOG_BYTES || !isAllowed(token)) stream.destroy();
      else stream.write(chunk);
    };
    const sendStatus = () => write(`event: status\ndata: ${JSON.stringify(getStatus())}\n\n`);
    const sendLogs = (entries: LogEntry[]) => {
      if (entries.length) write(`id: ${entries[entries.length - 1].id}\nevent: logs\ndata: ${JSON.stringify(entries)}\n\n`);
    };
    const onEntry = (entry: LogEntry) => sendLogs([entry]);

    // Ids restart with the process, so an id from before a restart must not hide new entries.
    const backlog = logs.since(0);
    const newestId = backlog.length ? backlog[backlog.length - 1].id : 0;
    write(`retry: 3000\n\n`);
    sendStatus();
    sendLogs(after > newestId ? backlog : logs.since(after));
    logs.on('entry', onEntry);
    statusEvents.on('change', sendStatus);
    const heartbeat = setInterval(() => write(': ping\n\n'), HEARTBEAT_MS);

    stream.on('error', () => undefined);
    stream.on('close', () => {
      clearInterval(heartbeat);
      logs.off('entry', onEntry);
      statusEvents.off('change', sendStatus);
      streams.delete(stream);
    });
  });

  if (fs.existsSync(options.staticDir)) {
    await app.register(fastifyStatic, { root: options.staticDir });
  } else {
    app.get('/', async (_request, reply) => reply.code(503).send('Web UI is not built. Run npm run build.'));
  }

  return app;
};
