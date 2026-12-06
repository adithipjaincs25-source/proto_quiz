export type MergeStrategy = 'keep_mine' | 'take_theirs' | 'combine';

export function resolveNotesConflict(params: {
  strategy: MergeStrategy;
  mine: string;
  theirs: string;
  theirVersion: number;
}): { content: string; nextVersion: number } {
  if (params.strategy === 'take_theirs') {
    return { content: params.theirs, nextVersion: params.theirVersion };
  }
  if (params.strategy === 'keep_mine') {
    return { content: params.mine, nextVersion: params.theirVersion };
  }
  const mineTrimmed = params.mine.trim();
  const theirsTrimmed = params.theirs.trim();
  if (!mineTrimmed) {
    return { content: theirsTrimmed, nextVersion: params.theirVersion };
  }
  if (!theirsTrimmed) {
    return { content: mineTrimmed, nextVersion: params.theirVersion };
  }
  if (mineTrimmed === theirsTrimmed) {
    return { content: theirsTrimmed, nextVersion: params.theirVersion };
  }
  const combined = `${theirsTrimmed}\n\n--- Merged Local Edits ---\n${mineTrimmed}`;
  return { content: combined, nextVersion: params.theirVersion };
}
