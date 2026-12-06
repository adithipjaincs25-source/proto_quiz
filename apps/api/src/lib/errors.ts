import type { FastifyError, FastifyReply, FastifyRequest } from 'fastify';
import { hasZodFastifySchemaValidationErrors } from 'fastify-type-provider-zod';
import { z } from 'zod';

export const errorResponseSchema = z.object({
  error: z.object({
    code: z.string(),
    message: z.string(),
    requestId: z.string(),
    details: z.unknown().optional(),
  }),
});

export type ErrorResponse = z.infer<typeof errorResponseSchema>;

export class AppError extends Error {
  public readonly statusCode: number;
  public readonly code: string;
  public readonly details?: unknown;
  public readonly isOperational: boolean;

  constructor(
    statusCode: number,
    code: string,
    message: string,
    details?: unknown,
    isOperational = true,
  ) {
    super(message);
    this.name = 'AppError';
    this.statusCode = statusCode;
    this.code = code;
    this.details = details;
    this.isOperational = isOperational;
  }
}

export function formatErrorResponse(
  code: string,
  message: string,
  requestId: string,
  details?: unknown,
): ErrorResponse {
  return {
    error: {
      code,
      message,
      requestId,
      ...(details !== undefined ? { details } : {}),
    },
  };
}

export function registerErrorHandlers(app: {
  setErrorHandler: (
    handler: (error: FastifyError, request: FastifyRequest, reply: FastifyReply) => void,
  ) => void;
  setNotFoundHandler: (
    handler: (request: FastifyRequest, reply: FastifyReply) => void,
  ) => void;
}): void {
  app.setNotFoundHandler((request, reply) => {
    void reply
      .status(404)
      .send(
        formatErrorResponse(
          'NOT_FOUND',
          `Route ${request.method} ${request.url} not found`,
          request.id,
        ),
      );
  });

  app.setErrorHandler((error, request, reply) => {
    if (hasZodFastifySchemaValidationErrors(error)) {
      const details = error.validation.map((issue) => ({
        path: issue.instancePath || '/',
        message: issue.message ?? 'Invalid value',
      }));
      void reply
        .status(400)
        .send(formatErrorResponse('VALIDATION_ERROR', 'Request validation failed', request.id, details));
      return;
    }

    if (error instanceof AppError) {
      if (!error.isOperational) {
        request.log.error({ err: error }, 'Non-operational AppError');
      }
      void reply
        .status(error.statusCode)
        .send(formatErrorResponse(error.code, error.message, request.id, error.details));
      return;
    }

    if (error.statusCode === 429) {
      void reply
        .status(429)
        .send(
          formatErrorResponse(
            'RATE_LIMITED',
            'Too many requests. Please slow down and try again.',
            request.id,
          ),
        );
      return;
    }

    if (error.statusCode && error.statusCode >= 400 && error.statusCode < 500) {
      void reply
        .status(error.statusCode)
        .send(
          formatErrorResponse(
            error.code || 'BAD_REQUEST',
            error.message || 'Bad request',
            request.id,
          ),
        );
      return;
    }

    // Unexpected 5xx error: log full error internally, never leak stack or internals to client
    request.log.error({ err: error }, 'Unhandled internal error');
    void reply
      .status(500)
      .send(
        formatErrorResponse(
          'INTERNAL_ERROR',
          'An unexpected internal error occurred',
          request.id,
        ),
      );
  });
}
