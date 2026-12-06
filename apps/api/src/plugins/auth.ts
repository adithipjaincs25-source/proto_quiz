import { and, eq, gt, isNull } from 'drizzle-orm';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { sessions, teamMembers, teams, users } from '@/db/schema/index.js';
import { AppError } from '@/lib/errors.js';
import { verifyAccessToken } from '@/modules/auth/tokens.js';

export type UserRole = 'participant' | 'organizer' | 'admin' | 'judge';
export type AgentRole = 'agent1' | 'agent2';

export interface AuthContext {
  userId: string;
  role: UserRole;
  sid: string;
  familyId: string;
  totpEnabled: boolean;
  mustChangePassword: boolean;
  disqualified: boolean;
}

export interface TeamContext {
  teamId: string;
  agentRole: AgentRole;
  teamStatus: string;
}

export interface RouteAuthPolicy {
  auth: 'public' | 'authenticated';
  roles?: UserRole[];
  allowDisqualified?: boolean;
  allowMustChangePassword?: boolean;
}

declare module 'fastify' {
  interface FastifyRequest {
    auth?: AuthContext;
    team?: TeamContext;
  }
  interface FastifyContextConfig {
    authPolicy?: RouteAuthPolicy;
  }
}

export function activeSessionRedisKey(userId: string): string {
  return `user:${userId}:sid`;
}

function extractAccessToken(request: FastifyRequest): string | null {
  const cookieToken = request.cookies?.access_token;
  if (cookieToken && cookieToken.length > 0) {
    return cookieToken;
  }
  const authHeader = request.headers.authorization;
  if (authHeader && authHeader.startsWith('Bearer ')) {
    const bearer = authHeader.slice(7).trim();
    return bearer.length > 0 ? bearer : null;
  }
  return null;
}

export interface RequireAuthOptions {
  allowDisqualified?: boolean;
  allowMustChangePassword?: boolean;
}

export function requireAuth(options: RequireAuthOptions = {}) {
  return async function authPreHandler(
    request: FastifyRequest,
    _reply: FastifyReply,
  ): Promise<void> {
    const token = extractAccessToken(request);
    if (!token) {
      throw new AppError(401, 'UNAUTHORIZED', 'Authentication required');
    }

    const claims = await verifyAccessToken(token, request.server.env.JWT_ACCESS_SECRET);

    // Single active session check: Redis allowlist first, DB fallback if Redis is down or cache miss
    let sessionValid = false;
    try {
      const activeSid = await request.server.redis.get(activeSessionRedisKey(claims.sub));
      if (activeSid !== null) {
        if (activeSid !== claims.sid) {
          throw new AppError(401, 'SESSION_REVOKED', 'Session has been revoked');
        }
        sessionValid = true;
      }
    } catch (err) {
      if (err instanceof AppError) {
        throw err;
      }
      // Redis unavailable: fall through to DB check
    }

    if (!sessionValid) {
      const [dbSession] = await request.server.db
        .select({ id: sessions.id })
        .from(sessions)
        .where(
          and(
            eq(sessions.id, claims.sid),
            eq(sessions.userId, claims.sub),
            isNull(sessions.revokedAt),
            gt(sessions.expiresAt, new Date()),
          ),
        )
        .limit(1);

      if (!dbSession) {
        throw new AppError(401, 'SESSION_REVOKED', 'Session is invalid or expired');
      }
    }

    const [user] = await request.server.db
      .select({
        id: users.id,
        role: users.role,
        totpEnabled: users.totpEnabled,
        mustChangePassword: users.mustChangePassword,
        isActive: users.isActive,
        disqualified: users.disqualified,
      })
      .from(users)
      .where(eq(users.id, claims.sub))
      .limit(1);

    if (!user || !user.isActive) {
      throw new AppError(401, 'ACCOUNT_INACTIVE', 'Account is inactive or unavailable');
    }

    if (user.disqualified && !options.allowDisqualified) {
      throw new AppError(403, 'DISQUALIFIED', 'Participant is disqualified');
    }

    if (user.mustChangePassword && !options.allowMustChangePassword) {
      throw new AppError(
        403,
        'PASSWORD_CHANGE_REQUIRED',
        'Password change is required before accessing this resource',
      );
    }

    request.auth = {
      userId: user.id,
      role: user.role,
      sid: claims.sid,
      familyId: claims.family,
      totpEnabled: user.totpEnabled,
      mustChangePassword: user.mustChangePassword,
      disqualified: user.disqualified,
    };
  };
}

export function requireRole(...allowedRoles: UserRole[]) {
  return async function rolePreHandler(
    request: FastifyRequest,
    _reply: FastifyReply,
  ): Promise<void> {
    if (!request.auth) {
      throw new AppError(401, 'UNAUTHORIZED', 'Authentication required');
    }
    if (!allowedRoles.includes(request.auth.role)) {
      throw new AppError(403, 'FORBIDDEN', 'Insufficient permissions');
    }
    if (
      (request.auth.role === 'organizer' || request.auth.role === 'admin') &&
      !request.auth.totpEnabled
    ) {
      throw new AppError(
        403,
        'TOTP_REQUIRED',
        'TOTP 2FA must be enabled for organizer and admin accounts',
      );
    }
  };
}

export function requireTeamMember(options: { allowDisqualified?: boolean } = {}) {
  return async function teamPreHandler(
    request: FastifyRequest,
    _reply: FastifyReply,
  ): Promise<void> {
    if (!request.auth) {
      throw new AppError(401, 'UNAUTHORIZED', 'Authentication required');
    }

    const [membership] = await request.server.db
      .select({
        teamId: teamMembers.teamId,
        agentRole: teamMembers.agentRole,
        teamStatus: teams.status,
      })
      .from(teamMembers)
      .innerJoin(teams, eq(teams.id, teamMembers.teamId))
      .where(eq(teamMembers.userId, request.auth.userId))
      .limit(1);

    if (!membership) {
      throw new AppError(403, 'NOT_IN_TEAM', 'You are not a member of any team');
    }

    if (membership.teamStatus === 'disqualified' && !options.allowDisqualified) {
      throw new AppError(403, 'TEAM_DISQUALIFIED', 'Your team has been disqualified');
    }

    request.team = {
      teamId: membership.teamId,
      agentRole: membership.agentRole,
      teamStatus: membership.teamStatus,
    };
  };
}

export function registerAuthPolicyEnforcement(app: FastifyInstance): string[] {
  const routesWithoutPolicy: string[] = [];

  app.addHook('onRoute', (routeOptions) => {
    const url = routeOptions.url;
    if (url.startsWith('/docs-api')) {
      return;
    }
    if (!routeOptions.config?.authPolicy) {
      routesWithoutPolicy.push(`${String(routeOptions.method)} ${url}`);
    }
  });

  app.addHook('onReady', async () => {
    if (routesWithoutPolicy.length > 0) {
      throw new Error(
        `Deny-by-default auth policy violation: routes missing config.authPolicy: ${routesWithoutPolicy.join(', ')}`,
      );
    }
  });

  return routesWithoutPolicy;
}
