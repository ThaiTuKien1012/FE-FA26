import { CAPACITY_SECTIONS, capacityUsage } from './f07.capacity';

type SavedPlacement = { zone: string; blockNo: number };

export function campaignValidationMessage(error: unknown, savedPlacements?: readonly SavedPlacement[]): string | null {
  if (!(error instanceof Error)) return null;
  const { status, code } = error as Error & { status?: number; code?: string };
  if (status !== 409) return null;
  const detail = /[.!?]$/.test(error.message) ? error.message : error.message + '.';
  if (code === 'SIMULATION_UNAVAILABLE_NO_EVALUATION_DATA') {
    return detail + ' Choose an evaluation period with eligible transactions to run Offline Simulation.';
  }

  const usage = savedPlacements && capacityUsage(savedPlacements);
  const details: string[] = [];
  let capacityViolation = false;
  for (const part of error.message.replace(/^Layout [AB] validation failed: /, '').split('; ')) {
    const total = /^Layout exceeds configured total placement capacity (\d+)$/.exec(part);
    if (total) {
      capacityViolation = true;
      if (usage && usage.totalPlacements > Number(total[1])) {
        details.push(`Total placements: ${usage.totalPlacements} used / ${total[1]} allowed.`);
      }
      continue;
    }
    const section = /^(\w+) exceeds configured (blocks|placements) capacity (\d+)$/.exec(part);
    const match = CAPACITY_SECTIONS.find(([zone]) => zone === section?.[1]);
    if (section && match) {
      capacityViolation = true;
      const unit = section[2] === 'blocks' ? 'blocks' : 'placements';
      const current = usage?.sections[match[0]][unit];
      if (current !== undefined && current > Number(section[3])) {
        details.push(`${match[1]} ${unit}: ${current} used / ${section[3]} allowed.`);
      }
    }
  }
  if (!capacityViolation) return null;
  return [detail, ...details, 'Remove or rearrange placements to meet the current limits before retrying.'].join(' ');
}
