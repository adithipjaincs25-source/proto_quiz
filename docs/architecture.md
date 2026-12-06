# Architecture

## Monorepo Layout

- `/apps/api`: Fastify 5 + TypeScript (strict ESM) backend.
  - `src/config`: Zod-validated environment configuration (`env.ts`).
  - `src/db`: Drizzle ORM schema (`schema/`), SQL migrations (`migrations/`), pool & runner (`index.ts`, `migrate.ts`, `seed-admin.ts`).
  - `src/plugins`: Fastify plugins (`config`, `db`, `redis`, `request-id`).
  - `src/lib`: Shared utilities (`logger.ts`, `errors.ts`).
  - `src/modules`: Feature modules (`routes.ts`, `schema.ts`, `service.ts`, `repo.ts`, `tests/`).
- `/docs`: VitePress documentation site.

## Error Contract

Every error response uses a single JSON envelope:

```json
{
  "error": {
    "code": "VALIDATION_ERROR",
    "message": "Request validation failed",
    "requestId": "550e8400-e29b-41d4-a716-446655440000",
    "details": []
  }
}
```

Stack traces and SQL error details are never exposed in HTTP responses.
