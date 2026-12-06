import type { FastifyInstance } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { errorResponseSchema } from '@/lib/errors.js';
import { requireAuth, requireRole } from '@/plugins/auth.js';
import { issueCsrfCookie } from '@/plugins/csrf.js';
import { z } from 'zod';
import { AuthRepo } from './repo.js';
import {
  adminResetPasswordResponseSchema,
  adminUserIdParamsSchema,
  changePasswordBodySchema,
  loginBodySchema,
  loginResponseSchema,
  meResponseSchema,
  mfaLoginBodySchema,
  mfaLoginResponseSchema,
  okResponseSchema,
  refreshResponseSchema,
  registerBodySchema,
  registerResponseSchema,
  totpEnrollResponseSchema,
  totpVerifyBodySchema,
  totpVerifyResponseSchema,
} from './schema.js';
import { AuthService } from './service.js';
import { clearAuthCookies, setAuthCookies } from './tokens.js';

export async function authRoutes(app: FastifyInstance): Promise<void> {
  const typedApp = app.withTypeProvider<ZodTypeProvider>();
  const service = new AuthService(new AuthRepo(app.db), app.redis, app.env);

  typedApp.get(
    '/auth/csrf',
    {
      config: { authPolicy: { auth: 'public' } },
      schema: {
        tags: ['Auth'],
        summary: 'Issue a double-submit CSRF cookie and token',
        response: { 200: z.object({ csrfToken: z.string() }) },
      },
    },
    async (_request, reply) => {
      const csrfToken = issueCsrfCookie(reply);
      return reply.status(200).send({ csrfToken });
    },
  );

  typedApp.post(
    '/auth/register',
    {
      config: {
        authPolicy: { auth: 'public' },
        rateLimit: { max: 15, timeWindow: '1 minute' },
      },
      schema: {
        tags: ['Auth'],
        summary: 'Register a participant account',
        body: registerBodySchema,
        response: {
          201: registerResponseSchema,
          400: errorResponseSchema,
          403: errorResponseSchema,
          409: errorResponseSchema,
        },
      },
    },
    async (request, reply) => {
      const user = await service.register({
        ...request.body,
        ip: request.ip,
      });
      return reply.status(201).send({ user });
    },
  );

  typedApp.post(
    '/auth/login',
    {
      config: {
        authPolicy: { auth: 'public' },
        rateLimit: { max: 600, timeWindow: '1 minute' },
      },
      schema: {
        tags: ['Auth'],
        summary: 'Authenticate with email and password',
        body: loginBodySchema,
        response: {
          200: loginResponseSchema,
          401: errorResponseSchema,
          403: errorResponseSchema,
          429: errorResponseSchema,
        },
      },
    },
    async (request, reply) => {
      const result = await service.login({
        ...request.body,
        ip: request.ip,
        userAgent: request.headers['user-agent'] ?? 'unknown',
      });

      if (result.requires2fa) {
        return reply.status(200).send({
          requires2fa: true,
          mfaToken: result.mfaToken,
        });
      }

      setAuthCookies(reply, {
        accessToken: result.accessToken,
        refreshToken: result.refreshToken,
      });

      return reply.status(200).send({
        requires2fa: false,
        user: result.user,
      });
    },
  );

  typedApp.post(
    '/auth/2fa/login',
    {
      config: {
        authPolicy: { auth: 'public' },
        rateLimit: { max: 15, timeWindow: '1 minute' },
      },
      schema: {
        tags: ['Auth'],
        summary: 'Complete 2FA login step with TOTP or recovery code',
        body: mfaLoginBodySchema,
        response: {
          200: mfaLoginResponseSchema,
          401: errorResponseSchema,
        },
      },
    },
    async (request, reply) => {
      const result = await service.completeMfaLogin({
        ...request.body,
        ip: request.ip,
        userAgent: request.headers['user-agent'] ?? 'unknown',
      });

      setAuthCookies(reply, {
        accessToken: result.accessToken,
        refreshToken: result.refreshToken,
      });

      return reply.status(200).send({ user: result.user });
    },
  );

  typedApp.post(
    '/auth/refresh',
    {
      config: { allowEmptyBody: true,
        authPolicy: { auth: 'public' },
        rateLimit: { max: 60, timeWindow: '1 minute' },
      },
      schema: {
        tags: ['Auth'],
        summary: 'Rotate refresh token and issue a new access token',
        response: {
          200: refreshResponseSchema,
          401: errorResponseSchema,
        },
      },
    },
    async (request, reply) => {
      const tokens = await service.refresh({
        refreshToken: request.cookies?.refresh_token,
        ip: request.ip,
        userAgent: request.headers['user-agent'] ?? 'unknown',
      });

      setAuthCookies(reply, tokens);
      return reply.status(200).send({ ok: true });
    },
  );

  typedApp.post(
    '/auth/logout',
    {
      config: { allowEmptyBody: true,
        authPolicy: { auth: 'authenticated', allowDisqualified: true, allowMustChangePassword: true },
      },
      preHandler: [requireAuth({ allowDisqualified: true, allowMustChangePassword: true })],
      schema: {
        tags: ['Auth'],
        summary: 'Logout current session',
        response: { 200: okResponseSchema },
      },
    },
    async (request, reply) => {
      await service.logout(request.auth!.userId, request.auth!.sid);
      clearAuthCookies(reply);
      return reply.status(200).send({ ok: true });
    },
  );

  typedApp.post(
    '/auth/logout-all',
    {
      config: { allowEmptyBody: true,
        authPolicy: { auth: 'authenticated', allowDisqualified: true, allowMustChangePassword: true },
      },
      preHandler: [requireAuth({ allowDisqualified: true, allowMustChangePassword: true })],
      schema: {
        tags: ['Auth'],
        summary: 'Revoke all sessions for the current user',
        response: { 200: okResponseSchema },
      },
    },
    async (request, reply) => {
      await service.logoutAll(request.auth!.userId);
      clearAuthCookies(reply);
      return reply.status(200).send({ ok: true });
    },
  );

  typedApp.post(
    '/auth/change-password',
    {
      config: {
        authPolicy: { auth: 'authenticated', allowMustChangePassword: true },
      },
      preHandler: [requireAuth({ allowMustChangePassword: true })],
      schema: {
        tags: ['Auth'],
        summary: 'Change current user password',
        body: changePasswordBodySchema,
        response: {
          200: okResponseSchema,
          400: errorResponseSchema,
          401: errorResponseSchema,
        },
      },
    },
    async (request, reply) => {
      await service.changePassword({
        userId: request.auth!.userId,
        currentPassword: request.body.currentPassword,
        newPassword: request.body.newPassword,
      });
      clearAuthCookies(reply);
      return reply.status(200).send({ ok: true });
    },
  );

  typedApp.post(
    '/auth/2fa/enroll',
    {
      config: { allowEmptyBody: true,
        authPolicy: { auth: 'authenticated', allowMustChangePassword: true },
      },
      preHandler: [requireAuth({ allowMustChangePassword: true })],
      schema: {
        tags: ['Auth'],
        summary: 'Begin TOTP 2FA enrollment',
        response: { 200: totpEnrollResponseSchema },
      },
    },
    async (request, reply) => {
      const result = await service.enrollTotp(request.auth!.userId);
      return reply.status(200).send(result);
    },
  );

  typedApp.post(
    '/auth/2fa/verify',
    {
      config: {
        authPolicy: { auth: 'authenticated', allowMustChangePassword: true },
      },
      preHandler: [requireAuth({ allowMustChangePassword: true })],
      schema: {
        tags: ['Auth'],
        summary: 'Verify TOTP code to enable 2FA and generate recovery codes',
        body: totpVerifyBodySchema,
        response: {
          200: totpVerifyResponseSchema,
          400: errorResponseSchema,
        },
      },
    },
    async (request, reply) => {
      const result = await service.verifyTotpEnrollment(
        request.auth!.userId,
        request.body.code,
      );
      return reply.status(200).send(result);
    },
  );

  typedApp.get(
    '/me',
    {
      config: {
        authPolicy: { auth: 'authenticated', allowDisqualified: true, allowMustChangePassword: true },
      },
      preHandler: [requireAuth({ allowDisqualified: true, allowMustChangePassword: true })],
      schema: {
        tags: ['Auth'],
        summary: 'Get authenticated user profile (whitelisted fields only)',
        response: { 200: meResponseSchema },
      },
    },
    async (request, reply) => {
      const user = await service.getMe(request.auth!.userId);
      return reply.status(200).send({ user });
    },
  );

  typedApp.post(
    '/admin/users/:id/revoke-sessions',
    {
      config: { allowEmptyBody: true,
        authPolicy: { auth: 'authenticated', roles: ['organizer', 'admin'] },
      },
      preHandler: [requireAuth(), requireRole('organizer', 'admin')],
      schema: {
        tags: ['Admin'],
        summary: 'Force-logout a user by revoking all their sessions',
        params: adminUserIdParamsSchema,
        response: {
          200: okResponseSchema,
          403: errorResponseSchema,
          404: errorResponseSchema,
        },
      },
    },
    async (request, reply) => {
      await service.adminRevokeSessions({
        actorId: request.auth!.userId,
        actorRole: request.auth!.role,
        targetUserId: request.params.id,
        ip: request.ip,
      });
      return reply.status(200).send({ ok: true });
    },
  );

  typedApp.post(
    '/admin/users/:id/reset-password',
    {
      config: { allowEmptyBody: true,
        authPolicy: { auth: 'authenticated', roles: ['organizer', 'admin'] },
      },
      preHandler: [requireAuth(), requireRole('organizer', 'admin')],
      schema: {
        tags: ['Admin'],
        summary: 'Reset a user password to a one-time temporary password',
        params: adminUserIdParamsSchema,
        response: {
          200: adminResetPasswordResponseSchema,
          403: errorResponseSchema,
          404: errorResponseSchema,
        },
      },
    },
    async (request, reply) => {
      const result = await service.adminResetPassword({
        actorId: request.auth!.userId,
        actorRole: request.auth!.role,
        targetUserId: request.params.id,
        ip: request.ip,
      });
      return reply.status(200).send(result);
    },
  );
}
