const MAXIMUM_CLOSED_FILES = 20;

/** Keep paths only: reopening must read disk, never revive discarded edits. */
export function rememberClosedFile(
  paths: readonly string[],
  path: string,
): readonly string[] {
  return [path, ...paths.filter((candidate) => candidate !== path)].slice(
    0,
    MAXIMUM_CLOSED_FILES,
  );
}
