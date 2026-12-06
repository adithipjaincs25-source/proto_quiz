import type { FastifyInstance } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { AppError, errorResponseSchema } from '@/lib/errors.js';
import { RealtimeHub } from '@/lib/realtime.js';
import { requireAuth, requireRole, requireTeamMember } from '@/plugins/auth.js';
import { AnalyticsRepo } from './repo.js';
import {
  achievementsResponseSchema,
  adminProgressResponseSchema,
  adminSubmissionsResponseSchema,
  analyticsResponseSchema,
  auditListResponseSchema,
  auditQuerySchema,
  disqualifyBodySchema,
  leaderboardResponseSchema,
  okResponseSchema,
  paginationQuerySchema,
  replayResponseSchema,
  resultsRevealBodySchema,
  shortlistQuerySchema,
  shortlistResponseSchema,
  spectatorQuerySchema,
  spectatorTokenResponseSchema,
  submissionsFilterQuerySchema,
  teamIdParamsSchema,
  walkthroughResponseSchema,
} from './schema.js';
import { AnalyticsService } from './service.js';

export async function analyticsRoutes(
  app: FastifyInstance,
  opts?: { hub?: RealtimeHub },
): Promise<void> {
  const typedApp = app.withTypeProvider<ZodTypeProvider>();
  const repo = new AnalyticsRepo(app.db);
  const hub = opts?.hub ?? new RealtimeHub(app.redis);
  const service = new AnalyticsService(repo, app.redis, hub, app.env);

  typedApp.get(
    '/leaderboard',
    {
      config: { authPolicy: { auth: 'authenticated', allowDisqualified: true } },
      preHandler: [requireAuth({ allowDisqualified: true })],
      schema: {
        tags: ['Leaderboard'],
        summary: 'Get cached live or frozen leaderboard',
        response: { 200: leaderboardResponseSchema },
      },
    },
    async (request, reply) => {
      const teamId =
        request.auth!.role === 'participant'
          ? (await repo.getAllNonDisqualifiedTeamsWithStats().then(() => null)) // fallback resolved below
          : null;
      void teamId;
      // Resolve participant's teamId if participant
      let resolvedTeamId: string | null = null;
      if (request.auth!.role === 'participant') {
        const { teamMembers } = await import('@/db/schema/index.js');
        const { eq } = await import('drizzle-orm');
        const [m] = await app.db
          .select({ teamId: teamMembers.teamId })
          .from(teamMembers)
          .where(eq(teamMembers.userId, request.auth!.userId))
          .limit(1);
        resolvedTeamId = m?.teamId ?? null;
      }

      const lb = await service.getLeaderboard({
        role: request.auth!.role,
        teamId: resolvedTeamId,
      });
      return reply.status(200).send(lb);
    },
  );

  typedApp.post(
    '/admin/leaderboard/rebuild',
    {
      config: { allowEmptyBody: true, authPolicy: { auth: 'authenticated', roles: ['organizer', 'admin'] } },
      preHandler: [requireAuth(), requireRole('organizer', 'admin')],
      schema: {
        tags: ['Admin'],
        summary: 'Rebuild Redis leaderboard sorted set from PostgreSQL',
        response: { 200: okResponseSchema },
      },
    },
    async (_request, reply) => {
      await service.rebuildLeaderboard();
      return reply.status(200).send({ ok: true });
    },
  );

  typedApp.post(
    '/admin/leaderboard/spectator-token',
    {
      config: { allowEmptyBody: true, authPolicy: { auth: 'authenticated', roles: ['organizer', 'admin'] } },
      preHandler: [requireAuth(), requireRole('organizer', 'admin')],
      schema: {
        tags: ['Admin'],
        summary: 'Generate signed expiring token for war-room spectator screen',
        response: { 200: spectatorTokenResponseSchema },
      },
    },
    async (_request, reply) => {
      return reply.status(200).send(service.generateSpectatorToken());
    },
  );

  typedApp.get(
    '/spectator/leaderboard',
    {
      config: { authPolicy: { auth: 'public' } },
      schema: {
        tags: ['Leaderboard'],
        summary: 'War-room spectator leaderboard gated by signed token',
        querystring: spectatorQuerySchema,
        response: { 200: leaderboardResponseSchema, 403: errorResponseSchema },
      },
    },
    async (request, reply) => {
      if (!service.verifySpectatorToken(request.query.token)) {
        throw new AppError(403, 'INVALID_SPECTATOR_TOKEN', 'Spectator token is invalid or expired');
      }
      const lb = await service.getLeaderboard({ role: 'spectator', teamId: null });
      return reply.status(200).send(lb);
    },
  );

  typedApp.get(
    '/admin/progress',
    {
      config: { authPolicy: { auth: 'authenticated', roles: ['organizer', 'admin', 'judge'] } },
      preHandler: [requireAuth(), requireRole('organizer', 'admin', 'judge')],
      schema: {
        tags: ['Admin Analytics'],
        summary: 'Paginated live team progress dashboard (cached 2s)',
        querystring: paginationQuerySchema,
        response: { 200: adminProgressResponseSchema },
      },
    },
    async (request, reply) => {
      const res = await service.getAdminProgress(request.query.page, request.query.limit);
      return reply.status(200).send(res);
    },
  );

  typedApp.get(
    '/admin/submissions',
    {
      config: { authPolicy: { auth: 'authenticated', roles: ['organizer', 'admin', 'judge'] } },
      preHandler: [requireAuth(), requireRole('organizer', 'admin', 'judge')],
      schema: {
        tags: ['Admin Analytics'],
        summary: 'Inspect submissions (field-level pass/fail only, never plaintext)',
        querystring: submissionsFilterQuerySchema,
        response: { 200: adminSubmissionsResponseSchema },
      },
    },
    async (request, reply) => {
      const res = await service.listSubmissions(request.query);
      return reply.status(200).send(res);
    },
  );

  typedApp.get(
    '/admin/analytics',
    {
      config: { authPolicy: { auth: 'authenticated', roles: ['organizer', 'admin', 'judge'] } },
      preHandler: [requireAuth(), requireRole('organizer', 'admin', 'judge')],
      schema: {
        tags: ['Admin Analytics'],
        summary: 'Per-stage solve rate, timing, wrong attempts, and hint usage (cached 10s)',
        response: { 200: analyticsResponseSchema },
      },
    },
    async (_request, reply) => {
      const res = await service.getAnalytics();
      return reply.status(200).send(res);
    },
  );

  typedApp.post(
    '/admin/teams/:id/disqualify',
    {
      config: { authPolicy: { auth: 'authenticated', roles: ['organizer', 'admin'] } },
      preHandler: [requireAuth(), requireRole('organizer', 'admin')],
      schema: {
        tags: ['Admin'],
        summary: 'Disqualify a team, remove from leaderboard, and revoke sessions',
        params: teamIdParamsSchema,
        body: disqualifyBodySchema,
        response: { 200: okResponseSchema, 404: errorResponseSchema },
      },
    },
    async (request, reply) => {
      await service.disqualifyTeam({
        actorId: request.auth!.userId,
        actorRole: request.auth!.role,
        ip: request.ip,
        teamId: request.params.id,
        reason: request.body.reason,
      });
      return reply.status(200).send({ ok: true });
    },
  );

  typedApp.post(
    '/admin/teams/:id/reinstate',
    {
      config: { allowEmptyBody: true, authPolicy: { auth: 'authenticated', roles: ['organizer', 'admin'] } },
      preHandler: [requireAuth(), requireRole('organizer', 'admin')],
      schema: {
        tags: ['Admin'],
        summary: 'Reinstate a disqualified team',
        params: teamIdParamsSchema,
        response: { 200: okResponseSchema, 404: errorResponseSchema },
      },
    },
    async (request, reply) => {
      await service.reinstateTeam({
        actorId: request.auth!.userId,
        actorRole: request.auth!.role,
        ip: request.ip,
        teamId: request.params.id,
      });
      return reply.status(200).send({ ok: true });
    },
  );

  typedApp.get(
    '/admin/export/results.csv',
    {
      config: { authPolicy: { auth: 'authenticated', roles: ['organizer', 'admin', 'judge'] }, rawStream: true },
      preHandler: [requireAuth(), requireRole('organizer', 'admin', 'judge')],
      schema: {
        tags: ['Admin Analytics'],
        summary: 'Export results as formula-sanitized CSV',
      },
    },
    async (_request, reply) => {
      const csv = await service.exportResultsCsv();
      return reply
        .status(200)
        .header('Content-Type', 'text/csv; charset=utf-8')
        .header('Content-Disposition', 'attachment; filename="nexacorp-results.csv"')
        .send(csv);
    },
  );

  typedApp.get(
    '/admin/export/results.xlsx',
    {
      config: { authPolicy: { auth: 'authenticated', roles: ['organizer', 'admin', 'judge'] }, rawStream: true },
      preHandler: [requireAuth(), requireRole('organizer', 'admin', 'judge')],
      schema: {
        tags: ['Admin Analytics'],
        summary: 'Export results as XLSX',
      },
    },
    async (_request, reply) => {
      const buf = await service.exportResultsXlsx();
      return reply
        .status(200)
        .header(
          'Content-Type',
          'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        )
        .header('Content-Disposition', 'attachment; filename="nexacorp-results.xlsx"')
        .send(buf);
    },
  );

  typedApp.get(
    '/admin/export/shortlist',
    {
      config: { authPolicy: { auth: 'authenticated', roles: ['organizer', 'admin', 'judge'] } },
      preHandler: [requireAuth(), requireRole('organizer', 'admin', 'judge')],
      schema: {
        tags: ['Admin Analytics'],
        summary: 'Export top-N Round 3 shortlist with tie-breaks applied',
        querystring: shortlistQuerySchema,
        response: { 200: shortlistResponseSchema },
      },
    },
    async (request, reply) => {
      const res = await service.getShortlist(request.query.top);
      return reply.status(200).send(res);
    },
  );

  typedApp.post(
    '/admin/mission/results-reveal',
    {
      config: { authPolicy: { auth: 'authenticated', roles: ['organizer', 'admin'] } },
      preHandler: [requireAuth(), requireRole('organizer', 'admin')],
      schema: {
        tags: ['Admin Mission'],
        summary: 'Toggle results reveal, live leaderboard, and public walkthrough flags',
        body: resultsRevealBodySchema,
        response: { 200: okResponseSchema, 404: errorResponseSchema },
      },
    },
    async (request, reply) => {
      await service.setResultsVisibility({
        actorId: request.auth!.userId,
        actorRole: request.auth!.role,
        ip: request.ip,
        ...request.body,
      });
      return reply.status(200).send({ ok: true });
    },
  );

  typedApp.get(
    '/admin/audit',
    {
      config: { authPolicy: { auth: 'authenticated', roles: ['organizer', 'admin', 'judge'] } },
      preHandler: [requireAuth(), requireRole('organizer', 'admin', 'judge')],
      schema: {
        tags: ['Admin'],
        summary: 'Searchable audit log viewer',
        querystring: auditQuerySchema,
        response: { 200: auditListResponseSchema },
      },
    },
    async (request, reply) => {
      const res = await service.listAuditLog(request.query);
      return reply.status(200).send(res);
    },
  );

  typedApp.get(
    '/admin/teams/:id/replay',
    {
      config: { authPolicy: { auth: 'authenticated', roles: ['organizer', 'admin', 'judge'] } },
      preHandler: [requireAuth(), requireRole('organizer', 'admin', 'judge')],
      schema: {
        tags: ['Admin Analytics'],
        summary: 'Post-event investigation replay timeline for a team',
        params: teamIdParamsSchema,
        response: { 200: replayResponseSchema, 404: errorResponseSchema },
      },
    },
    async (request, reply) => {
      const res = await service.getTeamReplay(request.params.id);
      return reply.status(200).send(res);
    },
  );

  typedApp.get(
    '/me/achievements',
    {
      config: { authPolicy: { auth: 'authenticated', roles: ['participant'], allowDisqualified: true } },
      preHandler: [
        requireAuth({ allowDisqualified: true }),
        requireRole('participant'),
        requireTeamMember({ allowDisqualified: true }),
      ],
      schema: {
        tags: ['Analytics'],
        summary: 'Get achievement badges earned by the caller team',
        response: { 200: achievementsResponseSchema },
      },
    },
    async (request, reply) => {
      const res = await service.getAchievements(request.team!.teamId);
      return reply.status(200).send(res);
    },
  );

  typedApp.get(
    '/me/certificate.pdf',
    {
      config: { authPolicy: { auth: 'authenticated', roles: ['participant'], allowDisqualified: true }, rawStream: true },
      preHandler: [
        requireAuth({ allowDisqualified: true }),
        requireRole('participant'),
        requireTeamMember({ allowDisqualified: true }),
      ],
      schema: {
        tags: ['Analytics'],
        summary: 'Download team completion certificate PDF (after results_revealed)',
      },
    },
    async (request, reply) => {
      const pdf = await service.generateCertificatePdf(request.team!.teamId);
      return reply
        .status(200)
        .header('Content-Type', 'application/pdf')
        .header('Content-Disposition', 'attachment; filename="nexacorp-certificate.pdf"')
        .send(pdf);
    },
  );

  typedApp.get(
    '/public/case-walkthrough',
    {
      config: { authPolicy: { auth: 'public' } },
      schema: {
        tags: ['Analytics'],
        summary: 'Post-event case walkthrough (only when ended and writeup_public=true)',
        response: { 200: walkthroughResponseSchema, 403: errorResponseSchema },
      },
    },
    async (_request, reply) => {
      const res = await service.getCaseWalkthrough();
      return reply.status(200).send(res);
    },
  );
}
