import { mkdirSync } from 'node:fs';
import path from 'node:path';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { createRequire } from 'node:module';
import type { Plugin } from 'vite';

interface Statement {
  run(...params: unknown[]): void;
}

interface DatabaseConnection {
  exec(sql: string): void;
  prepare(sql: string): Statement;
  transaction<T extends unknown[]>(fn: (...args: T) => void): (...args: T) => void;
}

interface DatabaseConstructor {
  new (filename: string): DatabaseConnection;
}

const require = createRequire(import.meta.url);
const Database = require('better-sqlite3') as DatabaseConstructor;

interface TelemetryDay {
  day: number;
  cash: number;
  revenueToday: number;
  costToday: number;
  netToday: number;
  degradation: number;
  gpusServing: number;
  freeGpus: number;
  reservedGpus: number;
  rentedGpus?: number;
  hype: number;
  trust: number;
  marketShare: number;
  tam: number;
}

interface TelemetryAction {
  day: number;
  action: unknown;
  warnings: string[];
}

interface TelemetryEvent {
  day: number;
  kind: string;
  message: string;
}

interface TelemetrySession {
  runId: string;
  startedAt: string;
  seed: number;
  ending?: string | { primary?: string };
  days: TelemetryDay[];
  actions: TelemetryAction[];
  events: TelemetryEvent[];
}

function readBody(req: IncomingMessage): Promise<string> {
  return new Promise((resolve, reject) => {
    let body = '';
    req.setEncoding('utf8');
    req.on('data', (chunk) => {
      body += chunk;
    });
    req.on('end', () => resolve(body));
    req.on('error', reject);
  });
}

function send(res: ServerResponse, statusCode: number): void {
  res.statusCode = statusCode;
  res.end();
}

export function telemetrySink(): Plugin {
  return {
    name: 'telemetry-sink',
    configureServer(server) {
      const telemetryDir = path.resolve(server.config.root, 'telemetry');
      mkdirSync(telemetryDir, { recursive: true });
      const db = new Database(path.join(telemetryDir, 'runs.db'));
      let loggedError = false;

      db.exec(`
        CREATE TABLE IF NOT EXISTS runs(
          id TEXT PRIMARY KEY,
          started_at TEXT,
          seed INTEGER,
          last_day INTEGER,
          ending TEXT,
          updated_at TEXT
        );
        CREATE TABLE IF NOT EXISTS days(
          run_id TEXT,
          day INTEGER,
          cash REAL,
          revenue REAL,
          cost REAL,
          net REAL,
          degradation REAL,
          gpus_serving REAL,
          free_gpus REAL,
          reserved_gpus REAL,
          rented_gpus REAL,
          hype REAL,
          trust REAL,
          market_share REAL,
          tam REAL,
          PRIMARY KEY(run_id, day)
        );
        CREATE TABLE IF NOT EXISTS actions(
          run_id TEXT,
          day INTEGER,
          seq INTEGER,
          action TEXT,
          warnings TEXT,
          PRIMARY KEY(run_id, day, seq)
        );
        CREATE TABLE IF NOT EXISTS events(
          run_id TEXT,
          day INTEGER,
          kind TEXT,
          message TEXT
        );
      `);

      const upsertRun = db.prepare(`
        INSERT INTO runs(id, started_at, seed, last_day, ending, updated_at)
        VALUES (@id, @started_at, @seed, @last_day, @ending, @updated_at)
        ON CONFLICT(id) DO UPDATE SET
          started_at = excluded.started_at,
          seed = excluded.seed,
          last_day = excluded.last_day,
          ending = excluded.ending,
          updated_at = excluded.updated_at
      `);
      const upsertDay = db.prepare(`
        INSERT OR REPLACE INTO days(
          run_id, day, cash, revenue, cost, net, degradation, gpus_serving,
          free_gpus, reserved_gpus, rented_gpus, hype, trust, market_share, tam
        )
        VALUES (
          @run_id, @day, @cash, @revenue, @cost, @net, @degradation, @gpus_serving,
          @free_gpus, @reserved_gpus, @rented_gpus, @hype, @trust, @market_share, @tam
        )
      `);
      const upsertAction = db.prepare(`
        INSERT OR REPLACE INTO actions(run_id, day, seq, action, warnings)
        VALUES (@run_id, @day, @seq, @action, @warnings)
      `);
      const deleteEvents = db.prepare('DELETE FROM events WHERE run_id = ?');
      const insertEvent = db.prepare(`
        INSERT INTO events(run_id, day, kind, message)
        VALUES (@run_id, @day, @kind, @message)
      `);

      const writeSession = db.transaction((session: TelemetrySession) => {
        const lastDay = session.days.reduce((max, day) => Math.max(max, day.day), 0);
        upsertRun.run({
          id: session.runId,
          started_at: session.startedAt,
          seed: session.seed,
          last_day: lastDay,
          ending: typeof session.ending === 'string' ? session.ending : (session.ending?.primary ?? null),
          updated_at: new Date().toISOString(),
        });
        for (const day of session.days) {
          upsertDay.run({
            run_id: session.runId,
            day: day.day,
            cash: day.cash,
            revenue: day.revenueToday,
            cost: day.costToday,
            net: day.netToday,
            degradation: day.degradation,
            gpus_serving: day.gpusServing,
            free_gpus: day.freeGpus,
            reserved_gpus: day.reservedGpus,
            rented_gpus: day.rentedGpus ?? 0,
            hype: day.hype,
            trust: day.trust,
            market_share: day.marketShare,
            tam: day.tam,
          });
        }
        session.actions.forEach((action, seq) => {
          upsertAction.run({
            run_id: session.runId,
            day: action.day,
            seq,
            action: JSON.stringify(action.action),
            warnings: JSON.stringify(action.warnings),
          });
        });
        deleteEvents.run(session.runId);
        for (const event of session.events) {
          insertEvent.run({
            run_id: session.runId,
            day: event.day,
            kind: event.kind,
            message: event.message,
          });
        }
      });

      server.middlewares.use('/__telemetry', async (req, res) => {
        if (req.method !== 'POST') {
          send(res, 404);
          return;
        }
        try {
          const session = JSON.parse(await readBody(req)) as TelemetrySession;
          writeSession(session);
          send(res, 204);
        } catch (error) {
          if (!loggedError) {
            loggedError = true;
            server.config.logger.error(`[telemetry] ${error instanceof Error ? error.stack : String(error)}`);
          }
          send(res, 500);
        }
      });
    },
  };
}
