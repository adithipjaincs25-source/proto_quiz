import { customType, pgEnum } from 'drizzle-orm/pg-core';

export const citext = customType<{ data: string }>({
  dataType() {
    return 'citext';
  },
});

export const userRoleEnum = pgEnum('user_role', [
  'participant',
  'organizer',
  'admin',
  'judge',
]);

export const teamStatusEnum = pgEnum('team_status', [
  'forming',
  'ready',
  'playing',
  'finished',
  'disqualified',
]);

export const agentRoleEnum = pgEnum('agent_role', ['agent1', 'agent2']);

export const missionStatusEnum = pgEnum('mission_status', [
  'draft',
  'scheduled',
  'live',
  'paused',
  'ended',
  'frozen',
]);

export const evidenceKindEnum = pgEnum('evidence_kind', [
  'table',
  'log',
  'email',
  'chat',
  'file',
  'note',
  'image',
]);

export const roleVisibilityEnum = pgEnum('role_visibility', [
  'both',
  'agent1',
  'agent2',
]);

export const integrityBadgeEnum = pgEnum('integrity_badge', [
  'verified',
  'partial',
  'failed',
  'none',
]);

export const contentStatusEnum = pgEnum('content_status', [
  'draft',
  'published',
]);

export const answerMatchTypeEnum = pgEnum('answer_match_type', [
  'exact',
  'set',
  'ordered_set',
]);

export const teamStageStatusEnum = pgEnum('team_stage_status', [
  'locked',
  'open',
  'solved',
]);

export const scoreReasonEnum = pgEnum('score_reason', [
  'stage_solve',
  'partial_credit',
  'speed_bonus',
  'hint_penalty',
  'wrong_attempt_penalty',
  'exit_code',
  'admin_adjustment',
]);

export const boardTagEnum = pgEnum('board_tag', [
  'none',
  'verified',
  'partial',
  'failed',
]);

export const securitySeverityEnum = pgEnum('security_severity', [
  'low',
  'medium',
  'high',
  'critical',
]);
