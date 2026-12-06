# System Design

## Goals
Support up to 500 concurrent students (250 two-player teams) in a live 45-minute cyber-investigation on a single lightweight Node 20 container backed by pooled PostgreSQL and Redis.

## Architecture

```mermaid
flowchart LR
  Vue["Vue 3 Client (TBD)"] -->|HTTPS + Cookies + SSE| API["Fastify 5 API (Stateless)"]
  API -->|Pooled SQL + RLS| PG["PostgreSQL 16"]
  API -->|Cache, Rate Limits, LB, Pub/Sub| Redis["Redis 7"]
  API -->|Optional Socratic AI| Claude["Anthropic Messages API"]
```

## Why We Chose X Over Y
- **Fastify + Zod over Express**: Schema-compiled serialization (`fast-json-stringify`) strips undeclared fields automatically and handles 500+ concurrent connections with minimal memory.
- **SSE over WebSockets**: Server-to-client fan-out is 95%+ of realtime traffic; SSE uses standard HTTP, supports automatic `Last-Event-ID` resume, and needs zero upgrade framing.
- **Monolith over Microservices**: One container avoids network hops, keeps transactions atomic inside PostgreSQL, and deploys cleanly on Render/Fly/Railway.
