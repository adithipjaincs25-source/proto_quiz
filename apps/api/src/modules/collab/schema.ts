import { z } from 'zod';

export const pollEventsQuerySchema = z
  .object({
    since: z.string().max(64).optional(),
  })
  .strict();

export const pollEventsResponseSchema = z.object({
  events: z.array(
    z.object({
      id: z.string(),
      channel: z.string(),
      type: z.string(),
      teamId: z.string().optional(),
      payload: z.unknown(),
      ts: z.string(),
    }),
  ),
});

export const presenceResponseSchema = z.object({
  members: z.array(
    z.object({
      userId: z.string().uuid(),
      displayName: z.string(),
      agentRole: z.enum(['agent1', 'agent2']),
      online: z.boolean(),
    }),
  ),
});

export const notesResponseSchema = z.object({
  content: z.string(),
  version: z.number().int(),
  updatedAt: z.string().nullable(),
});

export const putNotesBodySchema = z
  .object({
    content: z.string(),
    version: z.number().int().min(0),
  })
  .strict();

export const boardTagSchema = z.enum(['none', 'verified', 'partial', 'failed']);

export const boardItemSchema = z.object({
  id: z.string().uuid(),
  kind: z.string(),
  refEvidenceId: z.string().uuid().nullable(),
  x: z.number().int(),
  y: z.number().int(),
  label: z.string(),
  tag: boardTagSchema,
  version: z.number().int(),
});

export const boardListResponseSchema = z.object({
  items: z.array(boardItemSchema),
});

export const boardItemResponseSchema = z.object({
  item: boardItemSchema,
});

export const createBoardItemBodySchema = z
  .object({
    kind: z.string().trim().min(1).max(32),
    refEvidenceId: z.string().uuid().nullable().optional(),
    x: z.number().int().min(-10000).max(10000).default(0),
    y: z.number().int().min(-10000).max(10000).default(0),
    label: z.string().trim().min(1).max(200),
    tag: boardTagSchema.default('none'),
  })
  .strict();

export const updateBoardItemBodySchema = z
  .object({
    x: z.number().int().min(-10000).max(10000).optional(),
    y: z.number().int().min(-10000).max(10000).optional(),
    label: z.string().trim().min(1).max(200).optional(),
    tag: boardTagSchema.optional(),
    version: z.number().int().min(1),
  })
  .strict();

export const idParamsSchema = z
  .object({
    id: z.string().uuid(),
  })
  .strict();

export const createFindingBodySchema = z
  .object({
    stageId: z.string().uuid(),
    body: z.string().trim().min(1).max(1000),
  })
  .strict();

export const findingSchema = z.object({
  id: z.string().uuid(),
  fromUser: z.string().uuid(),
  toUser: z.string().uuid(),
  stageId: z.string().uuid(),
  body: z.string(),
  createdAt: z.string(),
});

export const findingResponseSchema = z.object({
  finding: findingSchema,
});

export const findingListResponseSchema = z.object({
  findings: z.array(findingSchema),
});

export const createChatBodySchema = z
  .object({
    body: z.string().trim().min(1).max(500),
  })
  .strict();

export const chatListQuerySchema = z
  .object({
    cursor: z.string().datetime().optional(),
    limit: z.coerce.number().int().min(1).max(100).default(50),
  })
  .strict();

export const chatMessageSchema = z.object({
  id: z.string().uuid(),
  userId: z.string().uuid(),
  displayName: z.string(),
  body: z.string(),
  createdAt: z.string(),
});

export const chatResponseSchema = z.object({
  message: chatMessageSchema,
});

export const chatListResponseSchema = z.object({
  messages: z.array(chatMessageSchema),
  nextCursor: z.string().nullable(),
});

export const timelineEntrySchema = z
  .object({
    label: z.string().trim().min(1).max(200),
    rawTime: z.string().trim().min(1).max(32),
    sourceClock: z.string().trim().min(1).max(64),
    correctedTime: z.string().trim().min(1).max(32),
    evidenceRef: z.string().trim().max(128).optional(),
  })
  .strict();

export const timelineResponseSchema = z.object({
  entries: z.array(timelineEntrySchema),
  version: z.number().int(),
});

export const putTimelineBodySchema = z
  .object({
    entries: z.array(timelineEntrySchema).max(100),
    version: z.number().int().min(0),
  })
  .strict();

export const suspectEntrySchema = z
  .object({
    person: z.string().trim().min(1).max(64),
    status: z.enum(['keep', 'remove', 'undecided']),
    reason: z.string().trim().max(300),
  })
  .strict();

export const suspectsResponseSchema = z.object({
  entries: z.array(suspectEntrySchema),
  version: z.number().int(),
});

export const putSuspectsBodySchema = z
  .object({
    entries: z.array(suspectEntrySchema).max(12),
    version: z.number().int().min(0),
  })
  .strict();

export const createAnnouncementBodySchema = z
  .object({
    missionId: z.string().uuid(),
    body: z.string().trim().min(1).max(1000),
    audience: z.union([
      z.object({ type: z.literal('all') }).strict(),
      z.object({ type: z.literal('teams'), teamIds: z.array(z.string().uuid()).min(1) }).strict(),
    ]),
  })
  .strict();

export const announcementSchema = z.object({
  id: z.string().uuid(),
  missionId: z.string().uuid(),
  body: z.string(),
  audience: z.unknown(),
  createdAt: z.string(),
});

export const announcementResponseSchema = z.object({
  announcement: announcementSchema,
});

export const announcementListResponseSchema = z.object({
  announcements: z.array(announcementSchema),
});

export const toggleLiveFeedBodySchema = z
  .object({
    enabled: z.boolean(),
  })
  .strict();

export const publicFeedResponseSchema = z.object({
  enabled: z.boolean(),
  events: z.array(
    z.object({
      teamName: z.string(),
      stagePosition: z.number().int(),
      solvedAt: z.string(),
    }),
  ),
});

export const okResponseSchema = z.object({
  ok: z.literal(true),
});
