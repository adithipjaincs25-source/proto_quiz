/* eslint-disable */
// Auto-generated from docs/public/openapi.json via scripts/gen-api-types.mjs

export interface ApiPaths {
  "/healthz": {
    GET: {
      request: never;
      response: {
      status: "ok";
      uptimeSeconds: number;
      timestamp: string;
    };
    };
  };
  "/readyz": {
    GET: {
      request: never;
      response: {
      status: "ready" | "not_ready";
      checks: {
        postgres: "ok" | "down";
        redis: "ok" | "down";
      };
      timestamp: string;
    };
    };
  };
  "/auth/csrf": {
    GET: {
      request: never;
      response: {
      csrfToken: string;
    };
    };
  };
  "/auth/register": {
    POST: {
      request: {
      email: string;
      rollNo: string;
      displayName: string;
      password: string;
      registrationCode: string;
      turnstileToken?: string;
    };
      response: {
      user: {
        id: string;
        email: string;
        displayName: string;
        rollNo: unknown;
        role: "participant" | "organizer" | "admin" | "judge";
        totpEnabled: boolean;
        mustChangePassword: boolean;
        isActive: boolean;
        disqualified: boolean;
        createdAt: string;
      };
    };
    };
  };
  "/auth/login": {
    POST: {
      request: {
      email: string;
      password: string;
      turnstileToken?: string;
    };
      response: {
      requires2fa: true;
      mfaToken: string;
    } | {
      requires2fa: false;
      user: {
        id: string;
        email: string;
        displayName: string;
        rollNo: unknown;
        role: "participant" | "organizer" | "admin" | "judge";
        totpEnabled: boolean;
        mustChangePassword: boolean;
        isActive: boolean;
        disqualified: boolean;
        createdAt: string;
      };
    };
    };
  };
  "/auth/2fa/login": {
    POST: {
      request: {
      mfaToken: string;
      code?: string;
      recoveryCode?: string;
    };
      response: {
      user: {
        id: string;
        email: string;
        displayName: string;
        rollNo: unknown;
        role: "participant" | "organizer" | "admin" | "judge";
        totpEnabled: boolean;
        mustChangePassword: boolean;
        isActive: boolean;
        disqualified: boolean;
        createdAt: string;
      };
    };
    };
  };
  "/auth/refresh": {
    POST: {
      request: never;
      response: {
      ok: true;
    };
    };
  };
  "/auth/logout": {
    POST: {
      request: never;
      response: {
      ok: true;
    };
    };
  };
  "/auth/logout-all": {
    POST: {
      request: never;
      response: {
      ok: true;
    };
    };
  };
  "/auth/change-password": {
    POST: {
      request: {
      currentPassword: string;
      newPassword: string;
    };
      response: {
      ok: true;
    };
    };
  };
  "/auth/2fa/enroll": {
    POST: {
      request: never;
      response: {
      otpauthUri: string;
      qrDataUrl: string;
    };
    };
  };
  "/auth/2fa/verify": {
    POST: {
      request: {
      code: string;
    };
      response: {
      totpEnabled: true;
      recoveryCodes: Array<string>;
    };
    };
  };
  "/me": {
    GET: {
      request: never;
      response: {
      user: {
        id: string;
        email: string;
        displayName: string;
        rollNo: unknown;
        role: "participant" | "organizer" | "admin" | "judge";
        totpEnabled: boolean;
        mustChangePassword: boolean;
        isActive: boolean;
        disqualified: boolean;
        createdAt: string;
      };
    };
    };
  };
  "/admin/users/{id}/revoke-sessions": {
    POST: {
      request: never;
      response: {
      ok: true;
    };
    };
  };
  "/admin/users/{id}/reset-password": {
    POST: {
      request: never;
      response: {
      userId: string;
      tempPassword: string;
      mustChangePassword: true;
    };
    };
  };
  "/teams": {
    POST: {
      request: {
      name: string;
    };
      response: {
      team: {
        id: string;
        name: string;
        inviteCode: string;
        status: "forming" | "ready" | "playing" | "finished" | "disqualified";
        readyA: boolean;
        readyB: boolean;
        swapPending: boolean;
        finalScore: number;
        members: Array<{
          displayName: string;
          agentRole: "agent1" | "agent2";
          ready: boolean;
        }>;
      };
    };
    };
  };
  "/teams/join": {
    POST: {
      request: {
      code: string;
    };
      response: {
      team: {
        id: string;
        name: string;
        inviteCode: string;
        status: "forming" | "ready" | "playing" | "finished" | "disqualified";
        readyA: boolean;
        readyB: boolean;
        swapPending: boolean;
        finalScore: number;
        members: Array<{
          displayName: string;
          agentRole: "agent1" | "agent2";
          ready: boolean;
        }>;
      };
    };
    };
  };
  "/teams/leave": {
    POST: {
      request: never;
      response: {
      ok: true;
    };
    };
  };
  "/teams/me": {
    PATCH: {
      request: {
      name: string;
    };
      response: {
      team: {
        id: string;
        name: string;
        inviteCode: string;
        status: "forming" | "ready" | "playing" | "finished" | "disqualified";
        readyA: boolean;
        readyB: boolean;
        swapPending: boolean;
        finalScore: number;
        members: Array<{
          displayName: string;
          agentRole: "agent1" | "agent2";
          ready: boolean;
        }>;
      };
    };
    };
    GET: {
      request: never;
      response: {
      team: {
        id: string;
        name: string;
        inviteCode: string;
        status: "forming" | "ready" | "playing" | "finished" | "disqualified";
        readyA: boolean;
        readyB: boolean;
        swapPending: boolean;
        finalScore: number;
        members: Array<{
          displayName: string;
          agentRole: "agent1" | "agent2";
          ready: boolean;
        }>;
      };
    };
    };
  };
  "/teams/me/swap-roles": {
    POST: {
      request: never;
      response: {
      status: "pending" | "swapped";
      team: {
        id: string;
        name: string;
        inviteCode: string;
        status: "forming" | "ready" | "playing" | "finished" | "disqualified";
        readyA: boolean;
        readyB: boolean;
        swapPending: boolean;
        finalScore: number;
        members: Array<{
          displayName: string;
          agentRole: "agent1" | "agent2";
          ready: boolean;
        }>;
      };
    };
    };
  };
  "/teams/me/ready": {
    POST: {
      request: never;
      response: {
      team: {
        id: string;
        name: string;
        inviteCode: string;
        status: "forming" | "ready" | "playing" | "finished" | "disqualified";
        readyA: boolean;
        readyB: boolean;
        swapPending: boolean;
        finalScore: number;
        members: Array<{
          displayName: string;
          agentRole: "agent1" | "agent2";
          ready: boolean;
        }>;
      };
    };
    };
  };
  "/admin/users": {
    GET: {
      request: never;
      response: {
      users: Array<{
        id: string;
        email: string;
        displayName: string;
        rollNo: unknown;
        role: "participant" | "organizer" | "admin" | "judge";
        totpEnabled: boolean;
        mustChangePassword: boolean;
        isActive: boolean;
        disqualified: boolean;
        createdAt: string;
      }>;
      total: number;
      page: number;
      limit: number;
    };
    };
  };
  "/admin/users/{id}": {
    PATCH: {
      request: {
      displayName?: string;
      rollNo?: unknown;
      role?: "participant" | "organizer" | "admin" | "judge";
      isActive?: boolean;
      disqualified?: boolean;
    };
      response: {
      user: {
        id: string;
        email: string;
        displayName: string;
        rollNo: unknown;
        role: "participant" | "organizer" | "admin" | "judge";
        totpEnabled: boolean;
        mustChangePassword: boolean;
        isActive: boolean;
        disqualified: boolean;
        createdAt: string;
      };
    };
    };
    DELETE: {
      request: never;
      response: {
      ok: true;
    };
    };
  };
  "/admin/import/users": {
    POST: {
      request: {
      csv: string;
    };
      response: {
      dryRun: boolean;
      valid: boolean;
      totalRows: number;
      validRows: number;
      errors: Array<{
        row: number;
        field: string;
        message: string;
      }>;
      credentialsCsv?: string;
      createdCount?: number;
    };
    };
  };
  "/admin/import/teams": {
    POST: {
      request: {
      csv: string;
    };
      response: {
      dryRun: boolean;
      valid: boolean;
      totalRows: number;
      validRows: number;
      errors: Array<{
        row: number;
        field: string;
        message: string;
      }>;
      credentialsCsv?: string;
      createdCount?: number;
    };
    };
  };
  "/admin/teams": {
    GET: {
      request: never;
      response: {
      teams: Array<{
        id: string;
        name: string;
        inviteCode: string;
        status: "forming" | "ready" | "playing" | "finished" | "disqualified";
        readyA: boolean;
        readyB: boolean;
        finalScore: number;
        startedAt: unknown;
        endedAt: unknown;
        members: Array<{
          userId: string;
          email: string;
          displayName: string;
          rollNo: unknown;
          agentRole: "agent1" | "agent2";
          ready: boolean;
        }>;
      }>;
      total: number;
      page: number;
      limit: number;
    };
    };
  };
  "/admin/teams/{id}": {
    GET: {
      request: never;
      response: {
      team: {
        id: string;
        name: string;
        inviteCode: string;
        status: "forming" | "ready" | "playing" | "finished" | "disqualified";
        readyA: boolean;
        readyB: boolean;
        finalScore: number;
        startedAt: unknown;
        endedAt: unknown;
        members: Array<{
          userId: string;
          email: string;
          displayName: string;
          rollNo: unknown;
          agentRole: "agent1" | "agent2";
          ready: boolean;
        }>;
      };
    };
    };
  };
  "/admin/teams/{id}/merge-into/{otherId}": {
    POST: {
      request: never;
      response: {
      ok: true;
    };
    };
  };
  "/admin/teams/{id}/move-member": {
    POST: {
      request: {
      userId: string;
      targetTeamId: string;
      agentRole?: "agent1" | "agent2";
    };
      response: {
      ok: true;
    };
    };
  };
  "/admin/teams/{id}/disband": {
    POST: {
      request: never;
      response: {
      ok: true;
    };
    };
  };
  "/admin/teams/{id}/force-ready": {
    POST: {
      request: never;
      response: {
      ok: true;
    };
    };
  };
  "/time": {
    GET: {
      request: never;
      response: {
      serverNowMs: number;
    };
    };
  };
  "/mission/public": {
    GET: {
      request: never;
      response: {
      mission: {
        id: string;
        name: string;
        status: "draft" | "scheduled" | "live" | "paused" | "ended" | "frozen";
        scheduledStart: unknown;
        serverNowMs: number;
      };
    };
    };
  };
  "/me/progress": {
    GET: {
      request: never;
      response: {
      mission: {
        id: string;
        name: string;
        status: "draft" | "scheduled" | "live" | "paused" | "ended" | "frozen";
        endsAt: unknown;
        pausedAt: unknown;
        lockdown: boolean;
        serverNowMs: number;
      };
      team: {
        id: string;
        status: string;
        finalScore: number;
      };
      stages: Array<{
        id: string;
        position: number;
        title: string;
        objective: string;
        points: number;
        status: "locked" | "open" | "solved";
        openedAt: unknown;
        solvedAt: unknown;
      }>;
      exitCodeUnlocked: boolean;
    };
    };
  };
  "/admin/missions": {
    POST: {
      request: {
      name: string;
      durationSeconds?: number;
      scheduledStart?: string;
      stages?: Array<{
        position: number;
        title: string;
        objective: string;
        points: number;
        timeBudgetSeconds: number;
        unlockRequiresPrevious?: boolean;
      }>;
    };
      response: {
      mission: {
        id: string;
        name: string;
        status: "draft" | "scheduled" | "live" | "paused" | "ended" | "frozen";
        scheduledStart: unknown;
        startedAt: unknown;
        endsAt: unknown;
        pausedAt: unknown;
        totalPausedSeconds: number;
        durationSeconds: number;
        everWentLive: boolean;
        lockdown: boolean;
        resultsRevealed: boolean;
        version: number;
      };
    };
    };
  };
  "/admin/missions/{id}": {
    PATCH: {
      request: {
      name?: string;
      durationSeconds?: number;
      scheduledStart?: unknown;
      resultsRevealed?: boolean;
    };
      response: {
      mission: {
        id: string;
        name: string;
        status: "draft" | "scheduled" | "live" | "paused" | "ended" | "frozen";
        scheduledStart: unknown;
        startedAt: unknown;
        endsAt: unknown;
        pausedAt: unknown;
        totalPausedSeconds: number;
        durationSeconds: number;
        everWentLive: boolean;
        lockdown: boolean;
        resultsRevealed: boolean;
        version: number;
      };
    };
    };
  };
  "/admin/missions/{id}/stages": {
    PUT: {
      request: {
      stages: Array<{
        position: number;
        title: string;
        objective: string;
        points: number;
        timeBudgetSeconds: number;
        unlockRequiresPrevious?: boolean;
      }>;
    };
      response: {
      ok: true;
    };
    };
  };
  "/admin/missions/{id}/transition": {
    POST: {
      request: {
      to: "draft" | "scheduled" | "live" | "paused" | "ended" | "frozen";
    };
      response: {
      mission: {
        id: string;
        name: string;
        status: "draft" | "scheduled" | "live" | "paused" | "ended" | "frozen";
        scheduledStart: unknown;
        startedAt: unknown;
        endsAt: unknown;
        pausedAt: unknown;
        totalPausedSeconds: number;
        durationSeconds: number;
        everWentLive: boolean;
        lockdown: boolean;
        resultsRevealed: boolean;
        version: number;
      };
    };
    };
  };
  "/admin/mission/lockdown": {
    POST: {
      request: {
      lockdown: boolean;
    };
      response: {
      mission: {
        id: string;
        name: string;
        status: "draft" | "scheduled" | "live" | "paused" | "ended" | "frozen";
        scheduledStart: unknown;
        startedAt: unknown;
        endsAt: unknown;
        pausedAt: unknown;
        totalPausedSeconds: number;
        durationSeconds: number;
        everWentLive: boolean;
        lockdown: boolean;
        resultsRevealed: boolean;
        version: number;
      };
    };
    };
  };
  "/admin/missions/{id}/teams/{teamId}/start": {
    POST: {
      request: never;
      response: {
      ok: true;
    };
    };
  };
  "/admin/missions/{id}/clone": {
    POST: {
      request: never;
      response: {
      mission: {
        id: string;
        name: string;
        status: "draft" | "scheduled" | "live" | "paused" | "ended" | "frozen";
        scheduledStart: unknown;
        startedAt: unknown;
        endsAt: unknown;
        pausedAt: unknown;
        totalPausedSeconds: number;
        durationSeconds: number;
        everWentLive: boolean;
        lockdown: boolean;
        resultsRevealed: boolean;
        version: number;
      };
    };
    };
  };
  "/admin/missions/{id}/reset-rehearsal": {
    POST: {
      request: {
      confirm?: string;
    };
      response: {
      ok: true;
    };
    };
  };
  "/stages/{position}/evidence": {
    GET: {
      request: never;
      response: {
      stagePosition: number;
      contentVersion: number;
      items: Array<{
        id: string;
        kind: "table" | "log" | "email" | "chat" | "file" | "note" | "image";
        title: string;
        body?: unknown;
        roleVisibility: "both" | "agent1" | "agent2";
        integrity: "verified" | "partial" | "failed" | "none";
        clockNotice: unknown;
        position: number;
        signedUrl?: string;
      }>;
    };
    };
  };
  "/evidence/files/{id}": {
    GET: {
      request: never;
      response: unknown;
    };
  };
  "/admin/missions/{missionId}/stages/{stageId}/evidence": {
    POST: {
      request: {
      kind: "table" | "log" | "email" | "chat" | "file" | "note" | "image";
      title: string;
      body: Record<string, unknown>;
      roleVisibility?: "both" | "agent1" | "agent2";
      integrity?: "verified" | "partial" | "failed" | "none";
      clockNotice?: unknown;
      position: number;
      status?: "draft" | "published";
      seedVariantKey?: unknown;
    };
      response: {
      item: {
        id: string;
        stageId: string;
        kind: "table" | "log" | "email" | "chat" | "file" | "note" | "image";
        title: string;
        body?: unknown;
        roleVisibility: "both" | "agent1" | "agent2";
        integrity: "verified" | "partial" | "failed" | "none";
        clockNotice: unknown;
        position: number;
        version: number;
        status: "draft" | "published";
        seedVariantKey: unknown;
      };
    };
    };
  };
  "/admin/evidence/{id}": {
    PATCH: {
      request: {
      kind?: "table" | "log" | "email" | "chat" | "file" | "note" | "image";
      title?: string;
      body?: Record<string, unknown>;
      roleVisibility?: "both" | "agent1" | "agent2";
      integrity?: "verified" | "partial" | "failed" | "none";
      clockNotice?: unknown;
      position?: number;
      status?: "draft" | "published";
      seedVariantKey?: unknown;
    };
      response: {
      item: {
        id: string;
        stageId: string;
        kind: "table" | "log" | "email" | "chat" | "file" | "note" | "image";
        title: string;
        body?: unknown;
        roleVisibility: "both" | "agent1" | "agent2";
        integrity: "verified" | "partial" | "failed" | "none";
        clockNotice: unknown;
        position: number;
        version: number;
        status: "draft" | "published";
        seedVariantKey: unknown;
      };
    };
    };
    DELETE: {
      request: never;
      response: {
      ok: true;
    };
    };
  };
  "/admin/missions/{missionId}/stages/{stageId}/evidence/reorder": {
    POST: {
      request: {
      orderedIds: Array<string>;
    };
      response: {
      ok: true;
    };
    };
  };
  "/admin/stages/{stageId}/answer-fields": {
    PUT: {
      request: {
      fields: Array<{
        key: string;
        label: string;
        points: number;
        matchType?: "exact" | "set" | "ordered_set";
        answers: Array<string | Array<string>>;
        position: number;
      }>;
    };
      response: {
      fields: Array<{
        id: string;
        key: string;
        label: string;
        points: number;
        matchType: "exact" | "set" | "ordered_set";
        position: number;
        variantCount: number;
      }>;
    };
    };
  };
  "/admin/answer-fields/{id}/variants": {
    POST: {
      request: {
      variants: Array<string | Array<string>>;
    };
      response: {
      ok: true;
    };
    };
  };
  "/admin/stages/{stageId}/hints": {
    PUT: {
      request: {
      hints: Array<{
        level: number;
        text: string;
        costPoints: number;
        cooldownSeconds?: number;
      }>;
    };
      response: {
      ok: true;
    };
    };
  };
  "/admin/missions/{id}/exit-code": {
    PUT: {
      request: {
      exitCode: string;
    };
      response: {
      ok: true;
    };
    };
  };
  "/admin/content/publish": {
    POST: {
      request: {
      missionId: string;
    };
      response: {
      missionId: string;
      contentVersion: number;
    };
    };
  };
  "/admin/content/rollback/{version}": {
    POST: {
      request: {
      missionId: string;
    };
      response: {
      missionId: string;
      contentVersion: number;
    };
    };
  };
  "/events": {
    GET: {
      request: never;
      response: unknown;
    };
  };
  "/events/poll": {
    GET: {
      request: never;
      response: {
      events: Array<{
        id: string;
        channel: string;
        type: string;
        teamId?: string;
        payload?: unknown;
        ts: string;
      }>;
    };
    };
  };
  "/team/presence": {
    GET: {
      request: never;
      response: {
      members: Array<{
        userId: string;
        displayName: string;
        agentRole: "agent1" | "agent2";
        online: boolean;
      }>;
    };
    };
  };
  "/team/notes": {
    GET: {
      request: never;
      response: {
      content: string;
      version: number;
      updatedAt: unknown;
    };
    };
    PUT: {
      request: {
      content: string;
      version: number;
    };
      response: {
      content: string;
      version: number;
      updatedAt: unknown;
    };
    };
  };
  "/team/board": {
    GET: {
      request: never;
      response: {
      items: Array<{
        id: string;
        kind: string;
        refEvidenceId: unknown;
        x: number;
        y: number;
        label: string;
        tag: "none" | "verified" | "partial" | "failed";
        version: number;
      }>;
    };
    };
    POST: {
      request: {
      kind: string;
      refEvidenceId?: unknown;
      x?: number;
      y?: number;
      label: string;
      tag?: "none" | "verified" | "partial" | "failed";
    };
      response: {
      item: {
        id: string;
        kind: string;
        refEvidenceId: unknown;
        x: number;
        y: number;
        label: string;
        tag: "none" | "verified" | "partial" | "failed";
        version: number;
      };
    };
    };
  };
  "/team/board/{id}": {
    PATCH: {
      request: {
      x?: number;
      y?: number;
      label?: string;
      tag?: "none" | "verified" | "partial" | "failed";
      version: number;
    };
      response: {
      item: {
        id: string;
        kind: string;
        refEvidenceId: unknown;
        x: number;
        y: number;
        label: string;
        tag: "none" | "verified" | "partial" | "failed";
        version: number;
      };
    };
    };
    DELETE: {
      request: never;
      response: {
      ok: true;
    };
    };
  };
  "/team/findings": {
    POST: {
      request: {
      stageId: string;
      body: string;
    };
      response: {
      finding: {
        id: string;
        fromUser: string;
        toUser: string;
        stageId: string;
        body: string;
        createdAt: string;
      };
    };
    };
    GET: {
      request: never;
      response: {
      findings: Array<{
        id: string;
        fromUser: string;
        toUser: string;
        stageId: string;
        body: string;
        createdAt: string;
      }>;
    };
    };
  };
  "/team/chat": {
    POST: {
      request: {
      body: string;
    };
      response: {
      message: {
        id: string;
        userId: string;
        displayName: string;
        body: string;
        createdAt: string;
      };
    };
    };
    GET: {
      request: never;
      response: {
      messages: Array<{
        id: string;
        userId: string;
        displayName: string;
        body: string;
        createdAt: string;
      }>;
      nextCursor: unknown;
    };
    };
  };
  "/team/timeline": {
    GET: {
      request: never;
      response: {
      entries: Array<{
        label: string;
        rawTime: string;
        sourceClock: string;
        correctedTime: string;
        evidenceRef?: string;
      }>;
      version: number;
    };
    };
    PUT: {
      request: {
      entries: Array<{
        label: string;
        rawTime: string;
        sourceClock: string;
        correctedTime: string;
        evidenceRef?: string;
      }>;
      version: number;
    };
      response: {
      entries: Array<{
        label: string;
        rawTime: string;
        sourceClock: string;
        correctedTime: string;
        evidenceRef?: string;
      }>;
      version: number;
    };
    };
  };
  "/team/suspects": {
    GET: {
      request: never;
      response: {
      entries: Array<{
        person: string;
        status: "keep" | "remove" | "undecided";
        reason: string;
      }>;
      version: number;
    };
    };
    PUT: {
      request: {
      entries: Array<{
        person: string;
        status: "keep" | "remove" | "undecided";
        reason: string;
      }>;
      version: number;
    };
      response: {
      entries: Array<{
        person: string;
        status: "keep" | "remove" | "undecided";
        reason: string;
      }>;
      version: number;
    };
    };
  };
  "/admin/announcements": {
    POST: {
      request: {
      missionId: string;
      body: string;
      audience: {
        type: "all";
      } | {
        type: "teams";
        teamIds: Array<string>;
      };
    };
      response: {
      announcement: {
        id: string;
        missionId: string;
        body: string;
        audience?: unknown;
        createdAt: string;
      };
    };
    };
  };
  "/announcements": {
    GET: {
      request: never;
      response: {
      announcements: Array<{
        id: string;
        missionId: string;
        body: string;
        audience?: unknown;
        createdAt: string;
      }>;
    };
    };
  };
  "/admin/mission/live-feed": {
    POST: {
      request: {
      enabled: boolean;
    };
      response: {
      ok: true;
    };
    };
  };
  "/feed/public": {
    GET: {
      request: never;
      response: {
      enabled: boolean;
      events: Array<{
        teamName: string;
        stagePosition: number;
        solvedAt: string;
      }>;
    };
    };
  };
  "/leaderboard": {
    GET: {
      request: never;
      response: {
      frozen: boolean;
      rankBand?: string;
      totalTeams: number;
      entries: Array<{
        rank: number;
        teamId: string;
        teamName: string;
        score: number;
        hintsUsed: number;
        elapsedSeconds: number;
      }>;
    };
    };
  };
  "/admin/leaderboard/rebuild": {
    POST: {
      request: never;
      response: {
      ok: true;
    };
    };
  };
  "/admin/leaderboard/spectator-token": {
    POST: {
      request: never;
      response: {
      token: string;
      expiresAt: string;
    };
    };
  };
  "/spectator/leaderboard": {
    GET: {
      request: never;
      response: {
      frozen: boolean;
      rankBand?: string;
      totalTeams: number;
      entries: Array<{
        rank: number;
        teamId: string;
        teamName: string;
        score: number;
        hintsUsed: number;
        elapsedSeconds: number;
      }>;
    };
    };
  };
  "/admin/progress": {
    GET: {
      request: never;
      response: {
      teams: Array<{
        teamId: string;
        teamName: string;
        status: string;
        currentStagePosition: number;
        solvedCount: number;
        hintsUsed: number;
        finalScore: number;
        lastActivityAt: unknown;
        onlineCount: number;
      }>;
      total: number;
      page: number;
      limit: number;
    };
    };
  };
  "/admin/submissions": {
    GET: {
      request: never;
      response: {
      submissions: Array<{
        id: string;
        teamId: string;
        teamName: string;
        stageId: string;
        correctFields: Array<string>;
        isCorrect: boolean;
        pointsDelta: number;
        createdAt: string;
      }>;
      total: number;
      page: number;
      limit: number;
    };
    };
  };
  "/admin/analytics": {
    GET: {
      request: never;
      response: {
      stages: Array<{
        stageId: string;
        position: number;
        title: string;
        openedCount: number;
        solvedCount: number;
        solveRate: number;
        meanSolveSeconds: unknown;
        medianSolveSeconds: unknown;
        wrongAttemptsTotal: number;
        hintsByLevel: {
          level1: number;
          level2: number;
          level3: number;
        };
      }>;
    };
    };
  };
  "/admin/teams/{id}/disqualify": {
    POST: {
      request: {
      reason: string;
    };
      response: {
      ok: true;
    };
    };
  };
  "/admin/teams/{id}/reinstate": {
    POST: {
      request: never;
      response: {
      ok: true;
    };
    };
  };
  "/admin/export/results.csv": {
    GET: {
      request: never;
      response: unknown;
    };
  };
  "/admin/export/results.xlsx": {
    GET: {
      request: never;
      response: unknown;
    };
  };
  "/admin/export/shortlist": {
    GET: {
      request: never;
      response: {
      shortlist: Array<{
        rank: number;
        teamId: string;
        teamName: string;
        score: number;
        hintsUsed: number;
        elapsedSeconds: number;
      }>;
    };
    };
  };
  "/admin/mission/results-reveal": {
    POST: {
      request: {
      resultsRevealed: boolean;
      liveBoardEnabled?: boolean;
      writeupPublic?: boolean;
    };
      response: {
      ok: true;
    };
    };
  };
  "/admin/audit": {
    GET: {
      request: never;
      response: {
      entries: Array<{
        id: number;
        actorId: unknown;
        actorRole: string;
        action: string;
        targetType: string;
        targetId: unknown;
        meta?: unknown;
        ip: unknown;
        createdAt: string;
      }>;
      total: number;
      page: number;
      limit: number;
    };
    };
  };
  "/admin/teams/{id}/replay": {
    GET: {
      request: never;
      response: {
      teamId: string;
      teamName: string;
      timeline: Array<{
        ts: string;
        kind: "stage_open" | "stage_solve" | "submission" | "hint" | "note_version";
        detail?: unknown;
      }>;
    };
    };
  };
  "/me/achievements": {
    GET: {
      request: never;
      response: {
      badges: Array<{
        id: string;
        title: string;
        description: string;
      }>;
    };
    };
  };
  "/me/certificate.pdf": {
    GET: {
      request: never;
      response: unknown;
    };
  };
  "/public/case-walkthrough": {
    GET: {
      request: never;
      response: {
      missionName: string;
      exitCode: string;
      stages: Array<{
        position: number;
        title: string;
        summary: string;
        answers: Record<string, unknown>;
      }>;
    };
    };
  };
  "/ai/coach": {
    POST: {
      request: {
      stage: number;
      question: string;
    };
      response: {
      reply: string;
      redacted: boolean;
      remainingForStage: number;
    };
    };
  };
  "/admin/ai/debrief/{teamId}": {
    POST: {
      request: never;
      response: {
      teamId: string;
      debrief: string;
      cached: boolean;
    };
    };
  };
  "/admin/ai/anomalies": {
    POST: {
      request: never;
      response: {
      summary: string;
      flagCount: number;
    };
    };
  };
  "/telemetry/focus": {
    POST: {
      request: {
      lostFocus: boolean;
      durationMs: number;
    };
      response: {
      ok: true;
    };
    };
  };
  "/admin/flags": {
    GET: {
      request: never;
      response: {
      flags: Array<{
        id: string;
        teamId: unknown;
        userId: unknown;
        kind: string;
        severity: "low" | "medium" | "high" | "critical";
        meta?: unknown;
        createdAt: string;
        reviewedBy: unknown;
        reviewedAt: unknown;
      }>;
      total: number;
      page: number;
      limit: number;
    };
    };
  };
  "/admin/flags/{id}/review": {
    POST: {
      request: {
      action: "reviewed" | "dismissed";
      note?: string;
    };
      response: {
      ok: true;
    };
    };
  };
  "/admin/audit/verify": {
    GET: {
      request: never;
      response: {
      valid: boolean;
      checkedCount: number;
      brokenAtId: unknown;
    };
    };
  };
  "/metrics": {
    GET: {
      request: never;
      response: unknown;
    };
  };
}

export type HttpMethod = 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
