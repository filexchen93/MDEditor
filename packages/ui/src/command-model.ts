export interface AppCommand {
  readonly id: string;
  readonly label: string;
  readonly keywords?: string;
  readonly shortcut?: string;
  readonly disabled?: boolean;
  readonly run: () => void;
}

export function filterCommands(
  commands: readonly AppCommand[],
  query: string,
): readonly AppCommand[] {
  const terms = query.trim().toLocaleLowerCase().split(/\s+/u).filter(Boolean);
  return commands.filter((command) =>
    terms.every((term) =>
      `${command.label} ${command.keywords ?? ""}`
        .toLocaleLowerCase()
        .includes(term),
    ),
  );
}
