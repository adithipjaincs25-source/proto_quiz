export type MissionOverlayKind = 'disqualified' | 'ended' | 'lockdown' | 'paused' | null;

export interface OverlayStateInput {
  missionStatus: string | undefined;
  lockdown: boolean | undefined;
  teamStatus: string | undefined;
  userDisqualified?: boolean | undefined;
}

export function getActiveOverlay(input: OverlayStateInput): MissionOverlayKind {
  if (input.userDisqualified || input.teamStatus === 'disqualified') {
    return 'disqualified';
  }
  if (input.missionStatus === 'ended' || input.missionStatus === 'frozen') {
    return 'ended';
  }
  if (input.lockdown) {
    return 'lockdown';
  }
  if (input.missionStatus === 'paused') {
    return 'paused';
  }
  return null;
}

export function resolveResumeStagePosition(
  stages: Array<{ position: number; status: 'locked' | 'open' | 'solved' }>,
  requestedPosition?: number,
): number {
  const unlocked = stages.filter((s) => s.status === 'open' || s.status === 'solved');
  if (unlocked.length === 0) return 1;

  if (
    requestedPosition !== undefined &&
    unlocked.some((s) => s.position === requestedPosition)
  ) {
    return requestedPosition;
  }

  const firstOpen = unlocked.find((s) => s.status === 'open');
  return firstOpen ? firstOpen.position : unlocked[unlocked.length - 1]!.position;
}
