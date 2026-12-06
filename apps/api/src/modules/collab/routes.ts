import type { FastifyInstance } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { errorResponseSchema } from '@/lib/errors.js';
import { EventBus } from '@/lib/events.js';
import { RealtimeHub } from '@/lib/realtime.js';
import { requireAuth, requireRole, requireTeamMember } from '@/plugins/auth.js';
import { CollabRepo } from './repo.js';
import {
  announcementListResponseSchema,
  announcementResponseSchema,
  boardItemResponseSchema,
  boardListResponseSchema,
  chatListQuerySchema,
  chatListResponseSchema,
  chatResponseSchema,
  createAnnouncementBodySchema,
  createBoardItemBodySchema,
  createChatBodySchema,
  createFindingBodySchema,
  findingListResponseSchema,
  findingResponseSchema,
  idParamsSchema,
  notesResponseSchema,
  okResponseSchema,
  pollEventsQuerySchema,
  pollEventsResponseSchema,
  presenceResponseSchema,
  publicFeedResponseSchema,
  putNotesBodySchema,
  putSuspectsBodySchema,
  putTimelineBodySchema,
  suspectsResponseSchema,
  timelineResponseSchema,
  toggleLiveFeedBodySchema,
  updateBoardItemBodySchema,
} from './schema.js';
import { CollabService } from './service.js';

export async function collabRoutes(
  app: FastifyInstance,
  opts?: { hub?: RealtimeHub },
): Promise<void> {
  const typedApp = app.withTypeProvider<ZodTypeProvider>();
  const repo = new CollabRepo(app.db);
  const hub = opts?.hub ?? new RealtimeHub(app.redis);
  const service = new CollabService(repo, app.redis, new EventBus(app.redis), hub);

  app.addHook('onClose', async () => {
    await hub.closeAll();
  });

  // SSE stream (one per user, authorized server-side)
  typedApp.get(
    '/events',
    {
      config: { authPolicy: { auth: 'authenticated', allowDisqualified: true }, rawStream: true },
      preHandler: [requireAuth({ allowDisqualified: true })],
      schema: {
        tags: ['Realtime'],
        summary: 'Authenticated Server-Sent Events stream',
      },
    },
    async (request, reply) => {
      const teamId = await repo.getUserTeamId(request.auth!.userId);
      const lastEventId =
        typeof request.headers['last-event-id'] === 'string'
          ? request.headers['last-event-id']
          : undefined;

      reply.hijack();
      reply.raw.writeHead(200, {
        'Content-Type': 'text/event-stream; charset=utf-8',
        'Cache-Control': 'no-cache, no-transform',
        Connection: 'keep-alive',
        'X-Accel-Buffering': 'no',
      });
      reply.raw.write(': connected\n\n');

      const client = await hub.registerClient({
        userId: request.auth!.userId,
        role: request.auth!.role,
        teamId,
        res: reply.raw,
        lastEventId,
      });

      request.raw.on('close', () => {
        hub.removeClient(client);
      });
    },
  );

  // Polling fallback when SSE is blocked
  typedApp.get(
    '/events/poll',
    {
      config: { authPolicy: { auth: 'authenticated', allowDisqualified: true } },
      preHandler: [requireAuth({ allowDisqualified: true })],
      schema: {
        tags: ['Realtime'],
        summary: 'Polling fallback for missed SSE events',
        querystring: pollEventsQuerySchema,
        response: { 200: pollEventsResponseSchema },
      },
    },
    async (request, reply) => {
      const teamId = await repo.getUserTeamId(request.auth!.userId);
      const channels = hub.authorizeChannels(request.auth!.role, teamId);
      const events = await hub.getMissedEvents(channels, request.query.since ?? '');
      return reply.status(200).send({ events });
    },
  );

  typedApp.get(
    '/team/presence',
    {
      config: { authPolicy: { auth: 'authenticated', roles: ['participant'] } },
      preHandler: [requireAuth(), requireRole('participant'), requireTeamMember()],
      schema: {
        tags: ['Collaboration'],
        summary: 'Get online/offline status of teammates',
        response: { 200: presenceResponseSchema },
      },
    },
    async (request, reply) => {
      const res = await service.getPresence(request.team!.teamId);
      return reply.status(200).send(res);
    },
  );

  typedApp.get(
    '/team/notes',
    {
      config: { authPolicy: { auth: 'authenticated', roles: ['participant'] } },
      preHandler: [requireAuth(), requireRole('participant'), requireTeamMember()],
      schema: {
        tags: ['Collaboration'],
        summary: 'Get shared team notes',
        response: { 200: notesResponseSchema },
      },
    },
    async (request, reply) => {
      const notes = await service.getNotes(request.team!.teamId);
      return reply.status(200).send(notes);
    },
  );

  typedApp.put(
    '/team/notes',
    {
      config: { authPolicy: { auth: 'authenticated', roles: ['participant'] } },
      preHandler: [requireAuth(), requireRole('participant'), requireTeamMember()],
      schema: {
        tags: ['Collaboration'],
        summary: 'Update shared team notes with optimistic concurrency',
        body: putNotesBodySchema,
        response: {
          200: notesResponseSchema,
          409: errorResponseSchema,
          413: errorResponseSchema,
        },
      },
    },
    async (request, reply) => {
      const notes = await service.putNotes({
        teamId: request.team!.teamId,
        userId: request.auth!.userId,
        content: request.body.content,
        version: request.body.version,
      });
      return reply.status(200).send(notes);
    },
  );

  typedApp.get(
    '/team/board',
    {
      config: { authPolicy: { auth: 'authenticated', roles: ['participant'] } },
      preHandler: [requireAuth(), requireRole('participant'), requireTeamMember()],
      schema: {
        tags: ['Collaboration'],
        summary: 'List evidence board items',
        response: { 200: boardListResponseSchema },
      },
    },
    async (request, reply) => {
      const res = await service.listBoard(request.team!.teamId);
      return reply.status(200).send(res);
    },
  );

  typedApp.post(
    '/team/board',
    {
      config: { authPolicy: { auth: 'authenticated', roles: ['participant'] } },
      preHandler: [requireAuth(), requireRole('participant'), requireTeamMember()],
      schema: {
        tags: ['Collaboration'],
        summary: 'Create an evidence board item',
        body: createBoardItemBodySchema,
        response: {
          201: boardItemResponseSchema,
          403: errorResponseSchema,
          409: errorResponseSchema,
        },
      },
    },
    async (request, reply) => {
      const item = await service.createBoardItem({
        teamId: request.team!.teamId,
        ...request.body,
      });
      return reply.status(201).send({ item });
    },
  );

  typedApp.patch(
    '/team/board/:id',
    {
      config: { authPolicy: { auth: 'authenticated', roles: ['participant'] } },
      preHandler: [requireAuth(), requireRole('participant'), requireTeamMember()],
      schema: {
        tags: ['Collaboration'],
        summary: 'Update an evidence board item (version-checked)',
        params: idParamsSchema,
        body: updateBoardItemBodySchema,
        response: {
          200: boardItemResponseSchema,
          404: errorResponseSchema,
          409: errorResponseSchema,
        },
      },
    },
    async (request, reply) => {
      const { version, ...patch } = request.body;
      const cleanPatch: {
        x?: number;
        y?: number;
        label?: string;
        tag?: 'none' | 'verified' | 'partial' | 'failed';
      } = {};
      if (patch.x !== undefined) cleanPatch.x = patch.x;
      if (patch.y !== undefined) cleanPatch.y = patch.y;
      if (patch.label !== undefined) cleanPatch.label = patch.label;
      if (patch.tag !== undefined) cleanPatch.tag = patch.tag;

      const item = await service.updateBoardItem({
        teamId: request.team!.teamId,
        id: request.params.id,
        version,
        patch: cleanPatch,
      });
      return reply.status(200).send({ item });
    },
  );

  typedApp.delete(
    '/team/board/:id',
    {
      config: { authPolicy: { auth: 'authenticated', roles: ['participant'] } },
      preHandler: [requireAuth(), requireRole('participant'), requireTeamMember()],
      schema: {
        tags: ['Collaboration'],
        summary: 'Delete an evidence board item',
        params: idParamsSchema,
        response: { 200: okResponseSchema, 404: errorResponseSchema },
      },
    },
    async (request, reply) => {
      await service.deleteBoardItem(request.team!.teamId, request.params.id);
      return reply.status(200).send({ ok: true });
    },
  );

  typedApp.post(
    '/team/findings',
    {
      config: { authPolicy: { auth: 'authenticated', roles: ['participant'] } },
      preHandler: [requireAuth(), requireRole('participant'), requireTeamMember()],
      schema: {
        tags: ['Collaboration'],
        summary: 'Send a finding to your teammate',
        body: createFindingBodySchema,
        response: { 201: findingResponseSchema, 409: errorResponseSchema },
      },
    },
    async (request, reply) => {
      const finding = await service.sendFinding({
        teamId: request.team!.teamId,
        fromUser: request.auth!.userId,
        stageId: request.body.stageId,
        body: request.body.body,
      });
      return reply.status(201).send({ finding });
    },
  );

  typedApp.get(
    '/team/findings',
    {
      config: { authPolicy: { auth: 'authenticated', roles: ['participant'] } },
      preHandler: [requireAuth(), requireRole('participant'), requireTeamMember()],
      schema: {
        tags: ['Collaboration'],
        summary: 'List team findings',
        response: { 200: findingListResponseSchema },
      },
    },
    async (request, reply) => {
      const items = await service.listFindings(request.team!.teamId);
      return reply.status(200).send({ findings: items });
    },
  );

  typedApp.post(
    '/team/chat',
    {
      config: { authPolicy: { auth: 'authenticated', roles: ['participant'] } },
      preHandler: [requireAuth(), requireRole('participant'), requireTeamMember()],
      schema: {
        tags: ['Collaboration'],
        summary: 'Send plain-text in-team chat message',
        body: createChatBodySchema,
        response: { 201: chatResponseSchema, 429: errorResponseSchema },
      },
    },
    async (request, reply) => {
      const message = await service.sendChatMessage({
        teamId: request.team!.teamId,
        userId: request.auth!.userId,
        body: request.body.body,
      });
      return reply.status(201).send({ message });
    },
  );

  typedApp.get(
    '/team/chat',
    {
      config: { authPolicy: { auth: 'authenticated', roles: ['participant'] } },
      preHandler: [requireAuth(), requireRole('participant'), requireTeamMember()],
      schema: {
        tags: ['Collaboration'],
        summary: 'List team chat messages with cursor pagination',
        querystring: chatListQuerySchema,
        response: { 200: chatListResponseSchema },
      },
    },
    async (request, reply) => {
      const res = await service.listChatMessages(
        request.team!.teamId,
        request.query.cursor,
        request.query.limit,
      );
      return reply.status(200).send(res);
    },
  );

  typedApp.get(
    '/team/timeline',
    {
      config: { authPolicy: { auth: 'authenticated', roles: ['participant'] } },
      preHandler: [requireAuth(), requireRole('participant'), requireTeamMember()],
      schema: {
        tags: ['Collaboration'],
        summary: 'Get team timeline builder state',
        response: { 200: timelineResponseSchema },
      },
    },
    async (request, reply) => {
      const res = await service.getTimeline(request.team!.teamId);
      return reply.status(200).send(res as never);
    },
  );

  typedApp.put(
    '/team/timeline',
    {
      config: { authPolicy: { auth: 'authenticated', roles: ['participant'] } },
      preHandler: [requireAuth(), requireRole('participant'), requireTeamMember()],
      schema: {
        tags: ['Collaboration'],
        summary: 'Save team timeline (version-checked)',
        body: putTimelineBodySchema,
        response: { 200: timelineResponseSchema, 409: errorResponseSchema },
      },
    },
    async (request, reply) => {
      const res = await service.putTimeline({
        teamId: request.team!.teamId,
        userId: request.auth!.userId,
        entries: request.body.entries,
        version: request.body.version,
      });
      return reply.status(200).send(res as never);
    },
  );

  typedApp.get(
    '/team/suspects',
    {
      config: { authPolicy: { auth: 'authenticated', roles: ['participant'] } },
      preHandler: [requireAuth(), requireRole('participant'), requireTeamMember()],
      schema: {
        tags: ['Collaboration'],
        summary: 'Get team suspect matrix working surface',
        response: { 200: suspectsResponseSchema },
      },
    },
    async (request, reply) => {
      const res = await service.getSuspects(request.team!.teamId);
      return reply.status(200).send(res as never);
    },
  );

  typedApp.put(
    '/team/suspects',
    {
      config: { authPolicy: { auth: 'authenticated', roles: ['participant'] } },
      preHandler: [requireAuth(), requireRole('participant'), requireTeamMember()],
      schema: {
        tags: ['Collaboration'],
        summary: 'Save team suspect matrix (version-checked)',
        body: putSuspectsBodySchema,
        response: { 200: suspectsResponseSchema, 409: errorResponseSchema },
      },
    },
    async (request, reply) => {
      const res = await service.putSuspects({
        teamId: request.team!.teamId,
        userId: request.auth!.userId,
        entries: request.body.entries,
        version: request.body.version,
      });
      return reply.status(200).send(res as never);
    },
  );

  typedApp.post(
    '/admin/announcements',
    {
      config: { authPolicy: { auth: 'authenticated', roles: ['organizer', 'admin'] } },
      preHandler: [requireAuth(), requireRole('organizer', 'admin')],
      schema: {
        tags: ['Admin'],
        summary: 'Broadcast announcement to all or selected teams',
        body: createAnnouncementBodySchema,
        response: { 201: announcementResponseSchema },
      },
    },
    async (request, reply) => {
      const announcement = await service.createAnnouncement({
        missionId: request.body.missionId,
        body: request.body.body,
        audience: request.body.audience,
        createdBy: request.auth!.userId,
      });
      return reply.status(201).send({ announcement });
    },
  );

  typedApp.get(
    '/announcements',
    {
      config: { authPolicy: { auth: 'authenticated', allowDisqualified: true } },
      preHandler: [requireAuth({ allowDisqualified: true })],
      schema: {
        tags: ['Collaboration'],
        summary: 'List announcements visible to the caller',
        response: { 200: announcementListResponseSchema },
      },
    },
    async (request, reply) => {
      const items = await service.listAnnouncements(request.auth!.userId);
      return reply.status(200).send({ announcements: items });
    },
  );

  typedApp.post(
    '/admin/mission/live-feed',
    {
      config: { authPolicy: { auth: 'authenticated', roles: ['organizer', 'admin'] } },
      preHandler: [requireAuth(), requireRole('organizer', 'admin')],
      schema: {
        tags: ['Admin Mission'],
        summary: 'Toggle public live event feed',
        body: toggleLiveFeedBodySchema,
        response: { 200: okResponseSchema },
      },
    },
    async (request, reply) => {
      await service.setLiveFeedEnabled(request.body.enabled);
      return reply.status(200).send({ ok: true });
    },
  );

  typedApp.get(
    '/feed/public',
    {
      config: { authPolicy: { auth: 'public' } },
      schema: {
        tags: ['Realtime'],
        summary: 'Public sanitized stage-clear ticker (no scores)',
        response: { 200: publicFeedResponseSchema },
      },
    },
    async (_request, reply) => {
      const feed = await service.getPublicLiveFeed();
      return reply.status(200).send(feed);
    },
  );
}
