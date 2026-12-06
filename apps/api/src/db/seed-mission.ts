import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { eq } from 'drizzle-orm';
import { loadEnv } from '@/config/env.js';
import { createDbConnection, type DbClient } from '@/db/index.js';
import {
  answerFields,
  evidenceItems,
  hints,
  missions,
  stages,
} from '@/db/schema/index.js';
import { computeFieldHmacs, hmacExactAnswer } from '@/lib/answers.js';
import { LocalDiskAssetStorage } from '@/lib/storage.js';

export const MAIN_MISSION_NAME = 'NexaCorp Round 2 Co-op Mission';
export const TUTORIAL_MISSION_NAME = 'NexaCorp Warm-Up Tutorial';

// Minimal 1x1 transparent PNG placeholder for drive_map.png
const PLACEHOLDER_PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=',
  'base64',
);

interface PrivateSeedOverride {
  exitCode?: string;
  stages?: Array<{ position: number; fields?: Array<{ fieldKey: string; answer: string }> }>;
}

function loadPrivateSeedOverride(): PrivateSeedOverride {
  const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../..');
  const privPath = path.join(repoRoot, 'seed/mission.private.json');
  const exPath = path.join(repoRoot, 'seed/mission.example.json');
  if (fs.existsSync(privPath)) {
    return JSON.parse(fs.readFileSync(privPath, 'utf8')) as PrivateSeedOverride;
  }
  if (process.env.NODE_ENV === 'production') {
    throw new Error('seed/mission.private.json is required when NODE_ENV=production');
  }
  if (fs.existsSync(exPath)) {
    return JSON.parse(fs.readFileSync(exPath, 'utf8')) as PrivateSeedOverride;
  }
  return {};
}

export async function seedRealMission(
  db: DbClient,
  pepper: string,
  storageDir = path.resolve(process.cwd(), 'storage/evidence'),
): Promise<{ mainMissionId: string; tutorialMissionId: string }> {
  const priv = loadPrivateSeedOverride();
  const exitCodePlain = priv.exitCode ?? 'FAKE_EXIT_00';
  const storage = new LocalDiskAssetStorage(storageDir);
  await storage.putFile('drive_map.png', PLACEHOLDER_PNG);

  const existingMain = await db
    .select({ id: missions.id, status: missions.status, startedAt: missions.startedAt })
    .from(missions)
    .where(eq(missions.name, MAIN_MISSION_NAME))
    .limit(1);

  let mainMissionId: string;

  if (existingMain.length > 0) {
    const existing = existingMain[0]!;
    if (existing.status !== 'draft' || existing.startedAt !== null) {
      // Idempotent guard: never overwrite or mutate a mission that has ever been live
      mainMissionId = existing.id;
    } else {
      mainMissionId = existing.id;
    }
  } else {
    mainMissionId = await db.transaction(async (tx) => {
      const [m] = await tx
        .insert(missions)
        .values({
          name: MAIN_MISSION_NAME,
          status: 'draft',
          durationSeconds: 2700,
          variantsEnabled: false,
          exitCodeHmac: hmacExactAnswer(exitCodePlain, pepper),
        })
        .returning({ id: missions.id });

      const mId = m!.id;

      // Stage 1
      const [s1] = await tx
        .insert(stages)
        .values({
          missionId: mId,
          position: 1,
          title: 'Stage 1: Fragment Reconstruction',
          objective: 'Reconstruct the access passphrase from verified Base64 fragments and reject the corrupted fragment.',
          points: 200,
          timeBudgetSeconds: 480,
          unlockRequiresPrevious: false,
        })
        .returning({ id: stages.id });

      await tx.insert(evidenceItems).values([
        {
          stageId: s1!.id,
          kind: 'table',
          title: 'Recovered Base64 Key Fragments',
          roleVisibility: 'agent1',
          integrity: 'partial',
          position: 0,
          status: 'published',
          body: {
            columns: ['Fragment', 'Payload', 'Captured At', 'Checksum'],
            rows: [
              ['A', 'TlJH', '01:32', 'Verified'],
              ['B', 'SEFXSzc=', '01:36', 'Verified'],
              ['C', 'TlJHSEFXSzE=', '01:40', 'Failed'],
            ],
          },
        },
        {
          stageId: s1!.id,
          kind: 'note',
          title: 'Reconstruction Protocol',
          roleVisibility: 'agent2',
          integrity: 'verified',
          position: 1,
          status: 'published',
          body: {
            text: 'Combine only Verified fragments in chronological order. Any fragment with a Failed checksum must be excluded.',
          },
        },
      ]);

      await tx.insert(answerFields).values([
        {
          stageId: s1!.id,
          key: 'password',
          label: 'Reconstructed Passphrase',
          points: 100,
          matchType: 'exact',
          answerHmac: computeFieldHmacs('exact', [priv.stages?.[0]?.fields?.[0]?.answer ?? 'FAKE_PASS_1'], pepper),
          position: 0,
        },
        {
          stageId: s1!.id,
          key: 'rejected_fragment',
          label: 'Rejected Fragment ID',
          points: 50,
          matchType: 'exact',
          answerHmac: computeFieldHmacs('exact', ['C', 'fragment c'], pepper),
          position: 1,
        },
        {
          stageId: s1!.id,
          key: 'reason',
          label: 'Reason for Rejection',
          points: 50,
          matchType: 'exact',
          answerHmac: computeFieldHmacs(
            'exact',
            ['checksum failed', 'failed checksum', 'unverified reconstruction'],
            pepper,
          ),
          position: 2,
        },
      ]);

      await tx.insert(hints).values([
        { stageId: s1!.id, level: 1, text: 'Decode each Base64 fragment before combining.', costPoints: 10, cooldownSeconds: 60 },
        { stageId: s1!.id, level: 2, text: 'Fragment C has a Failed checksum—exclude it.', costPoints: 25, cooldownSeconds: 120 },
        { stageId: s1!.id, level: 3, text: 'Join decoded A ("NRG") and B ("HAWK7").', costPoints: 50, cooldownSeconds: 180 },
      ]);

      // Stage 2
      const [s2] = await tx
        .insert(stages)
        .values({
          missionId: mId,
          position: 2,
          title: 'Stage 2: Clock-Skewed Intrusion Trace',
          objective: 'Correlate firewall and server logs accounting for the +6 minute server clock offset.',
          points: 250,
          timeBudgetSeconds: 540,
          unlockRequiresPrevious: true,
        })
        .returning({ id: stages.id });

      await tx.insert(evidenceItems).values([
        {
          stageId: s2!.id,
          kind: 'log',
          title: 'Auth Server Event Log',
          roleVisibility: 'agent1',
          integrity: 'verified',
          clockNotice: 'Server clock is +6 minutes ahead of firewall UTC.',
          position: 0,
          status: 'published',
          seedVariantKey: 'stage2_server',
          body: {
            events: [
              { time: '02:00', event: 'AUTH_FAIL', ip: '203.0.113.91' },
              { time: '02:07', event: 'AUTH_FAIL', ip: '203.0.113.91' },
              { time: '02:20', event: 'AUTH_SUCCESS', session: 'S-884', ip: '203.0.113.91' },
              { time: '02:23', event: 'RESTRICTED_DIR_ACCESS', workstation: 'WS-17', session: 'S-884' },
            ],
          },
        },
        {
          stageId: s2!.id,
          kind: 'log',
          title: 'Perimeter Firewall Log',
          roleVisibility: 'agent2',
          integrity: 'verified',
          clockNotice: 'Firewall timestamps are authoritative UTC.',
          position: 1,
          status: 'published',
          seedVariantKey: 'stage2_firewall',
          body: {
            events: [
              { time: '01:54', action: 'REJECTED', srcIp: '203.0.113.91' },
              { time: '02:01', action: 'REJECTED', srcIp: '203.0.113.91' },
              { time: '02:14', action: 'ALLOWED', srcIp: '203.0.113.91' },
              { time: '02:17', action: 'TRANSFER', srcIp: '203.0.113.91' },
            ],
          },
        },
      ]);

      await tx.insert(answerFields).values([
        { stageId: s2!.id, key: 'login_time', label: 'True Login Time (UTC)', points: 50, matchType: 'exact', answerHmac: computeFieldHmacs('exact', ['02:14'], pepper), position: 0 },
        { stageId: s2!.id, key: 'failed_attempts', label: 'Failed Attempts Before Login', points: 50, matchType: 'exact', answerHmac: computeFieldHmacs('exact', ['2'], pepper), position: 1 },
        { stageId: s2!.id, key: 'ip', label: 'Attacker IP', points: 50, matchType: 'exact', answerHmac: computeFieldHmacs('exact', ['203.0.113.91'], pepper), position: 2 },
        { stageId: s2!.id, key: 'session', label: 'Session ID', points: 50, matchType: 'exact', answerHmac: computeFieldHmacs('exact', ['S-884'], pepper), position: 3 },
        { stageId: s2!.id, key: 'workstation', label: 'Target Workstation', points: 50, matchType: 'exact', answerHmac: computeFieldHmacs('exact', ['WS-17'], pepper), position: 4 },
      ]);

      await tx.insert(hints).values([
        { stageId: s2!.id, level: 1, text: 'Subtract 6 minutes from server timestamps to match firewall UTC.', costPoints: 15, cooldownSeconds: 60 },
        { stageId: s2!.id, level: 2, text: 'Server 02:20 AUTH_SUCCESS corresponds to firewall 02:14 ALLOWED.', costPoints: 30, cooldownSeconds: 120 },
        { stageId: s2!.id, level: 3, text: 'Session S-884 accessed WS-17 after 2 failed attempts from 203.0.113.91.', costPoints: 60, cooldownSeconds: 180 },
      ]);

      // Stage 3
      const [s3] = await tx
        .insert(stages)
        .values({
          missionId: mId,
          position: 3,
          title: 'Stage 3: Phishing & Insider Comms',
          objective: 'Identify the spoofed security email, malicious attachment, and suspicious chat message.',
          points: 250,
          timeBudgetSeconds: 540,
          unlockRequiresPrevious: true,
        })
        .returning({ id: stages.id });

      await tx.insert(evidenceItems).values([
        {
          stageId: s3!.id,
          kind: 'email',
          title: 'Inbox Archive (E-11 to E-15)',
          roleVisibility: 'agent2',
          integrity: 'verified',
          position: 0,
          status: 'published',
          body: {
            emails: [
              { id: 'E-11', from: 'hr@nexacorp.com', subject: 'Q2 Policy', attachment: null },
              { id: 'E-12', from: 'support@nexacorp-security.com', subject: 'Urgent Session Audit', attachment: 'session_audit.html' },
              { id: 'E-13', from: 'it@nexacorp.com', subject: 'VPN Maintenance', attachment: null },
              { id: 'E-14', from: 'ops@nexacorp.com', subject: 'Shift Roster', attachment: 'roster.pdf' },
              { id: 'E-15', from: 'sec@nexacorp.com', subject: 'Badge Renewal', attachment: null },
            ],
          },
        },
        {
          stageId: s3!.id,
          kind: 'chat',
          title: 'Mail Gateway & Internal Chat Transcript',
          roleVisibility: 'agent1',
          integrity: 'verified',
          position: 1,
          status: 'published',
          body: {
            gatewayNote: 'External domain nexacorp-security.com failed DMARC.',
            messages: [
              { id: 'M-1', sender: 'Raj', text: 'Did anyone else get a weird audit link?' },
              { id: 'M-2', sender: 'Meera', text: 'Keep the access window open until 02:30, do not rotate keys yet.' },
            ],
            statement: 'Meera: I was asked to keep the access window open during maintenance.',
          },
        },
      ]);

      await tx.insert(answerFields).values([
        { stageId: s3!.id, key: 'email', label: 'Malicious Email ID', points: 60, matchType: 'exact', answerHmac: computeFieldHmacs('exact', ['E-12'], pepper), position: 0 },
        { stageId: s3!.id, key: 'domain', label: 'Spoofed Domain', points: 60, matchType: 'exact', answerHmac: computeFieldHmacs('exact', ['nexacorp-security.com'], pepper), position: 1 },
        { stageId: s3!.id, key: 'attachment', label: 'Malicious Attachment', points: 60, matchType: 'exact', answerHmac: computeFieldHmacs('exact', ['session_audit.html'], pepper), position: 2 },
        { stageId: s3!.id, key: 'suspicious_message', label: 'Suspicious Message ID or Quote', points: 70, matchType: 'exact', answerHmac: computeFieldHmacs('exact', ['M-2', 'keep the access window open until 02:30', 'access window'], pepper), position: 3 },
      ]);

      await tx.insert(hints).values([
        { stageId: s3!.id, level: 1, text: 'Check which domain is lookalike vs official nexacorp.com.', costPoints: 15, cooldownSeconds: 60 },
        { stageId: s3!.id, level: 2, text: 'E-12 from support@nexacorp-security.com carries an HTML attachment.', costPoints: 30, cooldownSeconds: 120 },
        { stageId: s3!.id, level: 3, text: 'Meera sent message M-2 asking to keep the access window open.', costPoints: 60, cooldownSeconds: 180 },
      ]);

      // Stage 4
      const [s4] = await tx
        .insert(stages)
        .values({
          missionId: mId,
          position: 4,
          title: 'Stage 4: Exfiltration & Drive Map',
          objective: 'Verify the authentic drop location and reject the decoy audit copy.',
          points: 250,
          timeBudgetSeconds: 540,
          unlockRequiresPrevious: true,
        })
        .returning({ id: stages.id });

      await tx.insert(evidenceItems).values([
        {
          stageId: s4!.id,
          kind: 'table',
          title: 'Recovered Storage Artifacts',
          roleVisibility: 'agent1',
          integrity: 'partial',
          position: 0,
          status: 'published',
          body: {
            files: [
              { name: 'fragment.html', ref: 'REF: RAVEN-27', integrity: 'Partial' },
              { name: 'falcon_note.txt', note: 'Confirm dock via verified map only', integrity: 'Verified' },
              { name: 'audit_view_copy.txt', dock: 'Dock 41', integrity: 'Failed' },
            ],
          },
        },
        {
          stageId: s4!.id,
          kind: 'image',
          title: 'Facility Drive Map (drive_map.png)',
          roleVisibility: 'agent2',
          integrity: 'verified',
          position: 1,
          status: 'published',
          body: {
            fileKey: 'drive_map.png',
            caption: 'Verified map shows active drop at Dock 14.',
          },
        },
      ]);

      await tx.insert(answerFields).values([
        { stageId: s4!.id, key: 'reference', label: 'HTML Fragment Reference', points: 80, matchType: 'exact', answerHmac: computeFieldHmacs('exact', ['RAVEN-27', 'REF: RAVEN-27'], pepper), position: 0 },
        { stageId: s4!.id, key: 'location', label: 'Verified Drop Location', points: 90, matchType: 'exact', answerHmac: computeFieldHmacs('exact', ['Dock 14'], pepper), position: 1 },
        { stageId: s4!.id, key: 'rejected', label: 'Rejected Decoy Location', points: 80, matchType: 'exact', answerHmac: computeFieldHmacs('exact', ['Dock 41'], pepper), position: 2 },
      ]);

      await tx.insert(hints).values([
        { stageId: s4!.id, level: 1, text: 'Never trust artifacts marked Failed.', costPoints: 15, cooldownSeconds: 60 },
        { stageId: s4!.id, level: 2, text: 'Compare audit_view_copy (Failed) with drive_map (Verified).', costPoints: 30, cooldownSeconds: 120 },
        { stageId: s4!.id, level: 3, text: 'Reference is RAVEN-27, verified location is Dock 14, rejected is Dock 41.', costPoints: 60, cooldownSeconds: 180 },
      ]);

      // Stage 5
      const [s5] = await tx
        .insert(stages)
        .values({
          missionId: mId,
          position: 5,
          title: 'Stage 5: Suspect Shortlist',
          objective: 'Apply the decision rule across badge, CCTV, and telemetry records to isolate the 3 suspects.',
          points: 300,
          timeBudgetSeconds: 600,
          unlockRequiresPrevious: true,
        })
        .returning({ id: stages.id });

      await tx.insert(evidenceItems).values([
        {
          stageId: s5!.id,
          kind: 'note',
          title: 'Clock Offsets & Evidence-Strength Guide',
          roleVisibility: 'both',
          integrity: 'verified',
          clockNotice: 'Building badge: -2 min | CCTV: -1 min | Telemetry: +-3 min',
          position: 0,
          status: 'published',
          body: {
            guide: 'Verified > Partial > Failed. Never merge conflicting integrity levels. Keep suspects present near the corrected intrusion window without verified alibis.',
            rule: 'Shortlist the 3 suspects matching physical + digital presence; remove the 3 cleared suspects.',
          },
        },
        {
          stageId: s5!.id,
          kind: 'table',
          title: 'Suspect Badge & File B-E Records',
          roleVisibility: 'both',
          integrity: 'verified',
          position: 1,
          status: 'published',
          body: {
            suspects: ['Kabir', 'Nisha', 'Omar', 'Raj', 'Meera', 'Zara'],
            note: 'Records File B, C, D, E clear Kabir, Nisha, and Omar; Raj (noted once as Dev), Meera, and Zara remain shortlisted.',
          },
        },
      ]);

      await tx.insert(answerFields).values([
        {
          stageId: s5!.id,
          key: 'shortlist',
          label: 'Shortlisted Suspects (3)',
          points: 150,
          matchType: 'set',
          answerHmac: computeFieldHmacs(
            'set',
            [
              ['Raj', 'Meera', 'Zara'],
              ['Dev', 'Meera', 'Zara'],
            ],
            pepper,
          ),
          position: 0,
        },
        {
          stageId: s5!.id,
          key: 'removed',
          label: 'Cleared / Removed Suspects (3)',
          points: 150,
          matchType: 'set',
          answerHmac: computeFieldHmacs('set', [['Kabir', 'Nisha', 'Omar']], pepper),
          position: 1,
        },
      ]);

      await tx.insert(hints).values([
        { stageId: s5!.id, level: 1, text: 'Correct badge (-2m) and CCTV (-1m) timestamps before comparing.', costPoints: 20, cooldownSeconds: 60 },
        { stageId: s5!.id, level: 2, text: 'Kabir, Nisha, and Omar have verified alibis.', costPoints: 40, cooldownSeconds: 120 },
        { stageId: s5!.id, level: 3, text: 'Shortlist: Raj, Meera, Zara (initials MRZ + 02 = Exit Code).', costPoints: 80, cooldownSeconds: 180 },
      ]);

      return mId;
    });
  }

  // Tutorial Mini-Mission (1 stage)
  const existingTut = await db
    .select({ id: missions.id })
    .from(missions)
    .where(eq(missions.name, TUTORIAL_MISSION_NAME))
    .limit(1);

  let tutorialMissionId: string;
  if (existingTut.length > 0) {
    tutorialMissionId = existingTut[0]!.id;
  } else {
    tutorialMissionId = await db.transaction(async (tx) => {
      const [tm] = await tx
        .insert(missions)
        .values({
          name: TUTORIAL_MISSION_NAME,
          status: 'draft',
          durationSeconds: 600,
          variantsEnabled: false,
          exitCodeHmac: hmacExactAnswer('TUT01', pepper),
        })
        .returning({ id: missions.id });

      const [ts1] = await tx
        .insert(stages)
        .values({
          missionId: tm!.id,
          position: 1,
          title: 'Warm-Up: Decode & Verify',
          objective: 'Practice decoding a Base64 token and checking an integrity badge.',
          points: 50,
          timeBudgetSeconds: 300,
          unlockRequiresPrevious: false,
        })
        .returning({ id: stages.id });

      await tx.insert(evidenceItems).values({
        stageId: ts1!.id,
        kind: 'note',
        title: 'Practice Clue',
        roleVisibility: 'both',
        integrity: 'verified',
        position: 0,
        status: 'published',
        body: { encoded: 'TkVYQQ==', hint: 'Decode Base64' },
      });

      await tx.insert(answerFields).values({
        stageId: ts1!.id,
        key: 'token',
        label: 'Decoded Token',
        points: 50,
        matchType: 'exact',
        answerHmac: computeFieldHmacs('exact', ['NEXA'], pepper),
        position: 0,
      });

      return tm!.id;
    });
  }

  return { mainMissionId, tutorialMissionId };
}

const isDirectExecution =
  process.argv[1] !== undefined &&
  path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isDirectExecution) {
  const env = loadEnv();
  const { pool, db } = createDbConnection(env.DATABASE_URL, 2);
  seedRealMission(db, env.ANSWER_HMAC_PEPPER)
    .then((res) => {
      process.stdout.write(
        `Seeded missions: main=${res.mainMissionId}, tutorial=${res.tutorialMissionId}\n`,
      );
      return pool.end();
    })
    .then(() => process.exit(0))
    .catch((err: unknown) => {
      const msg = err instanceof Error ? err.message : String(err);
      process.stderr.write(`Mission seed failed: ${msg}\n`);
      process.exit(1);
    });
}
