import crypto from 'node:crypto';

export interface TeamVariantValues {
  ip: string;
  session: string;
  workstation: string;
  login_time_fw: string;
  login_time_server: string;
  fw_fail_1: string;
  fw_fail_2: string;
  srv_fail_1: string;
  srv_fail_2: string;
  fw_transfer: string;
  srv_restricted: string;
}

function formatHhMm(totalMinutes: number): string {
  const hh = Math.floor(totalMinutes / 60) % 24;
  const mm = totalMinutes % 60;
  return `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}`;
}

export function generateTeamVariants(
  teamId: string,
  missionId: string,
  pepper: string,
): TeamVariantValues {
  const digest = crypto
    .createHmac('sha256', pepper)
    .update(`${teamId}:${missionId}`, 'utf8')
    .digest();

  const ipOctet = 20 + (digest[0]! % 200);
  const sessionNum = 100 + ((digest[1]! << 8 | digest[2]!) % 890);
  const wsNum = 10 + (digest[3]! % 39);

  // Base firewall login minute between 02:10 (130) and 02:40 (160)
  const fwLoginMin = 130 + (digest[4]! % 31);
  // Server clock is consistently +6 minutes ahead of firewall
  const srvLoginMin = fwLoginMin + 6;

  return {
    ip: `203.0.113.${ipOctet}`,
    session: `S-${sessionNum}`,
    workstation: `WS-${wsNum}`,
    login_time_fw: formatHhMm(fwLoginMin),
    login_time_server: formatHhMm(srvLoginMin),
    fw_fail_1: formatHhMm(fwLoginMin - 20),
    fw_fail_2: formatHhMm(fwLoginMin - 13),
    srv_fail_1: formatHhMm(srvLoginMin - 20),
    srv_fail_2: formatHhMm(srvLoginMin - 13),
    fw_transfer: formatHhMm(fwLoginMin + 3),
    srv_restricted: formatHhMm(srvLoginMin + 3),
  };
}

export function applyVariantTemplates<T>(value: T, variants: TeamVariantValues): T {
  if (typeof value === 'string') {
    return value.replace(/\{\{([a-z0-9_]+)\}\}/g, (match, key: string) => {
      const replacement = (variants as unknown as Record<string, string>)[key];
      return replacement ?? match;
    }) as unknown as T;
  }
  if (Array.isArray(value)) {
    return value.map((item) => applyVariantTemplates(item, variants)) as unknown as T;
  }
  if (value !== null && typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value)) {
      out[k] = applyVariantTemplates(v, variants);
    }
    return out as T;
  }
  return value;
}
