import * as dotenv from 'dotenv';
import path from 'path';
// Load root .env
dotenv.config({ path: path.resolve(__dirname, '../../../.env') });

import Fastify from 'fastify'
import cors from '@fastify/cors'
import * as Sentry from '@sentry/node'
import { ZodError } from 'zod'
import uploadRoutes from './routes/upload'
import casesRoutes from './routes/cases'
import permissionsRoutes from './routes/permissions'
import intakeRoutes from './routes/intake'
import qaRoutes from './routes/qa'
import opsRoutes from './routes/ops'
import nextStepsRoutes, { sharedReportRoutes } from './routes/next-steps'
import eligibilityRoutes, { deleteExpiredEligibilityDrafts } from './routes/eligibility'
import { registerClosure } from './services/closure'
import checkoutRoutes from './routes/checkout'
import authRecoveryRoutes from './routes/auth-recovery'
import meRoutes from './routes/me'
import flagsRoutes from './routes/flags'
import counselRoutes from './routes/counsel'
import counselCheckoutRoutes from './routes/counsel-checkout'
import mattersRoutes from './routes/matters'
import counselPacketRoutes from './routes/counsel-packet'
import packetRoutes from './routes/packets'
import stripeWebhookRoutes from './routes/stripe-webhooks'
import { reconcilePayments, getStripe } from './services/payments.service'
import fastifyMultipart from '@fastify/multipart';
import rateLimit from '@fastify/rate-limit';
import IORedis from 'ioredis';
import { REDIS_URL } from './lib/redis';
import { registerAuth } from './plugins/auth';

// Observability baseline (M0). No DSN → no-op; workers share this process so
// one init covers API + queue workers.
if (process.env.SENTRY_DSN) {
  Sentry.init({
    dsn: process.env.SENTRY_DSN,
    environment: process.env.NODE_ENV ?? 'development',
    tracesSampleRate: 0.1,
    // Sentry's Fastify hook captures independently of our onError hook: a
    // family's malformed date became a paging 'new issue' (2026-09-12).
    // Client-input errors are answered with a 400 and are not incidents.
    integrations: [
      Sentry.fastifyIntegration({
        shouldHandleError(error, _request, reply) {
          if (error instanceof ZodError) return false
          const sc = (error as { statusCode?: number }).statusCode ?? reply.statusCode
          return !sc || sc >= 500
        },
      }),
    ],
  })
}

export const fastify = Fastify({
  // Structured logging with PII scrubbing: credentials and cookies never land
  // in logs (data class C1/C2 rule, system design §11a.1).
  logger: {
    redact: {
      paths: [
        'req.headers.authorization',
        'req.headers.cookie',
        'res.headers["set-cookie"]',
      ],
      censor: '[REDACTED]',
    },
  },
})

fastify.addHook('onError', async (_request, _reply, error) => {
  // Client input errors (ZodError, any 4xx) are not server faults — don't
  // page Sentry for a mistyped password (the escalating-noise fix, 2026-09-03).
  const status = (error as { statusCode?: number }).statusCode
  if (error instanceof ZodError || (status && status < 500)) return
  if (process.env.SENTRY_DSN) Sentry.captureException(error)
})

// CORS pinned to the web origin (never `origin: true` — credentials flow here)
fastify.register(cors, {
  // Comma-separated origins: prod sets one; dev allows localhost + the
  // LAN address so a phone/laptop on the network can use the full app.
  origin: (process.env.WEB_ORIGIN ?? 'http://localhost:3000,http://192.168.154.213:3000').split(','),
  credentials: true,
  // @fastify/cors 11 answers preflights with GET,HEAD,POST only — the browser
  // then never sent our PATCH (promo deactivate, facts edit) or DELETE
  // (family account) at all; found in prod logs 2026-09-12: OPTIONS 204,
  // no PATCH after it.
  methods: ['GET', 'HEAD', 'POST', 'PUT', 'PATCH', 'DELETE'],
})

// Global error handler: a ZodError is a client input problem (400), NOT a
// server fault — throwing it unhandled returned 500s to customers (opaque
// "please try again") AND escalating Sentry noise (37 events from password
// typos, found 2026-09-03). Turn validation errors into a clean 400 with the
// first human-readable message; everything else stays a real 500 + Sentry.
fastify.setErrorHandler((err, request, reply) => {
  if (err instanceof ZodError) {
    const first = err.issues[0]
    return reply.status(400).send({ error: first?.message ?? 'Invalid request', field: first?.path?.join('.') })
  }
  const status = (err as { statusCode?: number }).statusCode
  if (status && status < 500) {
    return reply.status(status).send({ error: (err as { message?: string }).message ?? 'Invalid request' })
  }
  request.log.error({ err }, 'unhandled error')
  return reply.status(500).send({ error: 'Something went wrong on our end.' })
})

// Site closure (services/closure.ts): with SITE_CLOSED=1, routes that start
// new business answer 410 before auth runs. Existing customers are untouched.
registerClosure(fastify)

// Every route below requires a verified NextAuth session (plugins/auth.ts).
registerAuth(fastify)

// Rate limiting (launch gate 4a / SRE-6). Redis-backed so limits hold across
// instances; enableOfflineQueue:false + skipOnError:true make it fail-open
// when Redis is down (dev graceful-degradation path) instead of hanging.
const useRedisStore = process.env.NODE_ENV !== 'test';
const rateLimitRedis = useRedisStore
  ? new IORedis(REDIS_URL, { enableOfflineQueue: false, maxRetriesPerRequest: null })
  : undefined;
rateLimitRedis?.on('error', () => {}); // limiter skips on error; don't spam logs
fastify.register(rateLimit, {
  global: true,
  max: 300,
  timeWindow: '1 minute',
  skipOnError: true,
  ...(rateLimitRedis ? { redis: rateLimitRedis } : {}),
})

fastify.register(fastifyMultipart, {
  limits: {
    fileSize: 500 * 1024 * 1024 // 500MB — accommodates ZIP archives containing PDFs and transcripts
  }
})

fastify.register(uploadRoutes, { prefix: '/upload' })
fastify.register(casesRoutes, { prefix: '/cases' })
fastify.register(intakeRoutes, { prefix: '/cases' })
fastify.register(qaRoutes, { prefix: '/qa' })
fastify.register(opsRoutes, { prefix: '/ops' })
fastify.register(nextStepsRoutes, { prefix: '/cases' })
fastify.register(sharedReportRoutes, { prefix: '/shared' })
fastify.register(permissionsRoutes, { prefix: '/permissions' })
fastify.register(eligibilityRoutes, { prefix: '/eligibility' })
fastify.register(checkoutRoutes) // /buy/account + /checkout/session
fastify.register(stripeWebhookRoutes, { prefix: '/webhooks' })
fastify.register(authRecoveryRoutes, { prefix: '/auth' })
fastify.register(counselRoutes, { prefix: '/counsel' }) // professional sign-up + /counsel/me (persona plan A)
fastify.register(counselCheckoutRoutes, { prefix: '/counsel' }) // quotes, packs, credits, allowance (persona plan B); dark behind counsel_checkout
fastify.register(mattersRoutes, { prefix: '/counsel/matters' }) // matter intake for counsel (persona plan C), behind counsel_surfaces
fastify.register(counselPacketRoutes, { prefix: '/counsel/matters' }) // the counsel packet, JSON and PDF (persona plan E), behind counsel_surfaces
fastify.register(packetRoutes, { prefix: '/cases' }) // the family's side of the clinic inbox (persona plan I)
fastify.register(meRoutes, { prefix: '/me' })
fastify.register(flagsRoutes) // GET /flags — effective feature flags for the caller's tenant

fastify.get('/', async (request, reply) => {
  return { hello: 'world' }
})

// go_live_readiness P0-2: platform health checks hit this — it must prove
// the dependencies, not just the event loop. 200 only when Postgres AND
// Redis answer; 503 otherwise so the platform stops routing traffic here.
fastify.get('/healthz', async (_request, reply) => {
  const checks: Record<string, boolean> = { db: false, redis: false };
  try {
    const prisma = (await import('@hg/database')).default;
    await prisma.$queryRaw`SELECT 1`;
    checks.db = true;
  } catch { /* stays false */ }
  try {
    const { createConnection } = await import('./lib/redis');
    const conn = createConnection();
    checks.redis = (await conn.ping()) === 'PONG';
    conn.disconnect();
  } catch { /* stays false */ }
  const ok = checks.db && checks.redis;
  // Render sets RENDER_GIT_COMMIT on every deploy; the post-deploy E2E workflow
  // (.github/workflows/staging-e2e.yml) polls it to know the new build is live.
  return reply.status(ok ? 200 : 503).send({ ok, ...checks, commit: process.env.RENDER_GIT_COMMIT ?? null });
});

async function probeRedis(): Promise<boolean> {
  const probe = new IORedis(REDIS_URL, {
    lazyConnect: true,
    connectTimeout: 2000,
    maxRetriesPerRequest: null,
    retryStrategy: () => null // one attempt only — no reconnect loop
  });
  probe.on('error', () => {}); // suppress events; we only care about the connect() outcome
  try {
    await probe.connect();
    await probe.quit();
    return true;
  } catch {
    probe.disconnect(false);
    return false;
  }
}

const start = async () => {
  const redisAvailable = await probeRedis();

  if (redisAvailable) {
    // Start queue workers (they connect to Redis on import)
    await Promise.all([
      import('./workers/ingestion.worker'),
      import('./workers/analysis.worker'),
      import('./workers/zip.worker'),
    ]);

    // Transactional-outbox publisher (M1): tails unpublished CaseEvents and
    // publishes the customer-visible view to case-progress:{caseId} —
    // the ONLY publisher on that channel (M1 exit criterion).
    const { startCaseEventOutbox } = await import('@hg/database');
    const { createConnection } = await import('./lib/redis');
    const stopOutbox = startCaseEventOutbox(createConnection(), {
      onError: (e) => fastify.log.error({ err: e }, 'case-event outbox publish failed'),
    });
    // Graceful shutdown (go_live_readiness P0-2): the platform's deploys
    // send SIGTERM and expect an EXIT — a handler alone keeps the process
    // alive forever (found by smoke test). Drain in order: outbox, queue
    // workers, HTTP; force-exit after 15s so a hung drain can't wedge a
    // deploy.
    let shuttingDown = false;
    const shutdown = (signal: string) => {
      if (shuttingDown) return;
      shuttingDown = true;
      fastify.log.info({ signal }, 'shutting down');
      const force = setTimeout(() => process.exit(1), 15_000);
      force.unref();
      void (async () => {
        try {
          stopOutbox();
          const { analysisWorker } = await import('./workers/analysis.worker');
          const { ingestionWorker } = await import('./workers/ingestion.worker');
          const { zipWorker } = await import('./workers/zip.worker');
          await Promise.allSettled([analysisWorker.close(), ingestionWorker.close(), zipWorker.close()]);
          await fastify.close();
        } finally {
          process.exit(0);
        }
      })();
    };
    process.on('SIGTERM', () => shutdown('SIGTERM'));
    process.on('SIGINT', () => shutdown('SIGINT'));

    // Register Bull Board (requires active queue connections)
    const { createBullBoard } = await import('@bull-board/api');
    const { BullMQAdapter } = await import('@bull-board/api/bullMQAdapter');
    const { FastifyAdapter } = await import('@bull-board/fastify');
    const { ingestionQueue, graphQueue, analysisQueue } = await import('./services/queue');

    const serverAdapter = new FastifyAdapter();
    createBullBoard({
      queues: [
        new BullMQAdapter(ingestionQueue),
        new BullMQAdapter(graphQueue),
        new BullMQAdapter(analysisQueue)
      ],
      serverAdapter,
    });
    serverAdapter.setBasePath('/admin/queues');
    fastify.register(serverAdapter.registerPlugin(), { prefix: '/admin/queues' });
  } else {
    console.warn(
      `[Redis] Not reachable at ${REDIS_URL} — queue workers and /admin/queues disabled.\n` +
      `  Start services: docker compose up redis -d`
    );
  }

  // Housekeeping: S0 draft TTL enforcement (ENG-7) and hourly Stripe
  // reconciliation (ENG-5 — the automated half of the webhook-loss runbook).
  void deleteExpiredEligibilityDrafts().catch((e) =>
    fastify.log.error({ err: e }, 'draft TTL sweep failed')
  );
  setInterval(() => {
    void deleteExpiredEligibilityDrafts().catch((e) =>
      fastify.log.error({ err: e }, 'draft TTL sweep failed')
    );
  }, 6 * 60 * 60 * 1000).unref();

  // Pending-appeal reminders (G-E1): daily sweep, one email per lead, ever.
  setInterval(() => {
    void import('./routes/eligibility').then(({ sendPendingAppealReminders }) =>
      sendPendingAppealReminders().catch((e) => fastify.log.warn({ err: e }, 'pending-appeal reminder sweep failed'))
    );
  }, 24 * 3600 * 1000).unref();

  // Feedback +7d follow-ups: daily sweep (customer_feedback_program.md §2)
  // — independent of Stripe configuration.
  setInterval(() => {
    void import('./services/feedback.service').then(({ sendFeedbackFollowups }) =>
      sendFeedbackFollowups().catch((e) => fastify.log.warn({ err: e }, 'feedback follow-up sweep failed'))
    );
  }, 24 * 3600 * 1000).unref();

  // Sign-in log retention (staff_console.md §12 "Sign-in log and alerts"):
  // attempts older than 180 days go, hourly. Also on demand: POST /ops/sign-ins/prune.
  setInterval(() => {
    void import('./services/sign-ins.service').then(({ pruneSignInAttempts }) =>
      pruneSignInAttempts()
        .then((r) => { if (r.deleted > 0) fastify.log.info(r, 'sign-in attempts pruned'); })
        .catch((e) => fastify.log.warn({ err: e }, 'sign-in prune sweep failed'))
    );
  }, 60 * 60 * 1000).unref();

  if (getStripe()) {
    // Once shortly after start, then hourly: the timer alone was reset by
    // every deploy, so on a busy release day the sweep never ran (2026-09-12).
    setTimeout(() => {
      void reconcilePayments()
        .then((r) => { if (r.healed > 0) fastify.log.warn(r, 'startup reconciliation healed missed webhooks'); })
        .catch((e) => fastify.log.error({ err: e }, 'startup payment reconciliation failed'));
    }, 30_000).unref();
    setInterval(() => {
      void reconcilePayments()
        .then((r) => {
          if (r.healed > 0) fastify.log.warn(r, 'reconciliation healed missed webhooks');
        })
        .catch((e) => fastify.log.error({ err: e }, 'payment reconciliation failed'));
    }, 60 * 60 * 1000).unref();
  }

  try {
    await fastify.listen({ port: Number(process.env.PORT ?? '') || 3001, host: '0.0.0.0' })
  } catch (err) {
    fastify.log.error(err)
    process.exit(1)
  }
}

if (process.env.NODE_ENV !== 'test') {
  start()
}
