export interface AppCommand {
  readonly id: string;
  readonly label: string;
  readonly keywords?: string;
  readonly shortcut?: string;
  readonly shortcutAliases?: readonly string[];
  readonly disabled?: boolean;
  readonly disabledReason?: string;
  readonly run: () => void;
}

type SearchableCommand = Pick<
  AppCommand,
  "label" | "keywords" | "shortcut" | "shortcutAliases"
>;

function isAppleShortcuts(): boolean {
  return (
    typeof navigator !== "undefined" &&
    /Mac|iPhone|iPad|iPod/u.test(navigator.platform)
  );
}

function shortcutSignature(value: string): string | null {
  const parts = value
    .trim()
    .toLocaleLowerCase("en-US")
    .replace(/ctrl\s*\/\s*⌘/gu, "mod")
    .split(/[+\s]+/u)
    .filter(Boolean);
  let modifiers = 0;
  let key: string | null = null;
  for (const part of parts) {
    if (["mod", "cmd", "command", "meta", "⌘"].includes(part)) {
      modifiers |= 1;
    } else if (part === "ctrl" || part === "control") {
      modifiers |= isAppleShortcuts() ? 8 : 1;
    } else if (part === "shift") {
      modifiers |= 2;
    } else if (part === "alt" || part === "option") {
      modifiers |= 4;
    } else {
      const printableKey =
        part.length === 1 &&
        part.charCodeAt(0) >= 33 &&
        part.charCodeAt(0) <= 126;
      if (
        key !== null ||
        (!printableKey &&
          !/^f(?:[1-9]|1[0-9]|2[0-4])$/u.test(part) &&
          ![
            "enter",
            "escape",
            "tab",
            "backspace",
            "delete",
            "home",
            "end",
            "arrowup",
            "arrowdown",
            "arrowleft",
            "arrowright",
          ].includes(part))
      )
        return null;
      key = part;
    }
  }
  return key !== null &&
    ((modifiers & 13) !== 0 || /^f(?:[1-9]|1[0-9]|2[0-4])$/u.test(key))
    ? `${modifiers}:${key}`
    : null;
}

function normalizeSearchText(value: string): string {
  return value
    .trim()
    .toLocaleLowerCase()
    .replace(/\s+/gu, " ")
    .replace(/\s*[:：]\s*/gu, "：");
}

function commandTitle(
  command: SearchableCommand,
  query: string,
  terms: readonly string[],
) {
  const label = normalizeSearchText(command.label);
  const separator = label.indexOf("：");
  const category = separator < 0 ? "" : label.slice(0, separator);
  const title = label.slice(separator + 1);
  const actionQuery = terms.filter((term) => term !== category).join(" ");
  const exact = label === query || title === query || title === actionQuery;
  return { label, category, title, actionQuery, exact };
}

export function filterCommands<Command extends SearchableCommand>(
  commands: readonly Command[],
  query: string,
): readonly Command[] {
  const shortcut = shortcutSignature(query);
  if (shortcut !== null)
    return commands.filter((command) =>
      [command.shortcut, ...(command.shortcutAliases ?? [])].some(
        (binding) =>
          binding !== undefined && shortcutSignature(binding) === shortcut,
      ),
    );
  const text = normalizeSearchText(query);
  if (text === "") return commands;
  const terms = text.split(" ");
  const exact: Command[] = [];
  const categoryMatches: Command[] = [];
  const titlePrefixes: Command[] = [];
  const labelMatches: Command[] = [];
  const aliasMatches: Command[] = [];
  for (const command of commands) {
    const name = commandTitle(command, text, terms);
    if (name.exact) exact.push(command);
    else if (name.category === text) categoryMatches.push(command);
    else if (terms.every((term) => name.label.includes(term))) {
      const matches =
        name.actionQuery && name.title.startsWith(name.actionQuery)
          ? titlePrefixes
          : labelMatches;
      matches.push(command);
    } else {
      const searchable = normalizeSearchText(
        `${name.label} ${command.keywords ?? ""} ${command.shortcut ?? ""} ${(command.shortcutAliases ?? []).join(" ")}`,
      );
      if (terms.every((term) => searchable.includes(term)))
        aliasMatches.push(command);
    }
  }
  return [
    ...exact,
    ...categoryMatches,
    ...titlePrefixes,
    ...labelMatches,
    ...aliasMatches,
  ];
}

export function preferredCommand(
  results: readonly AppCommand[],
  query: string,
): AppCommand | undefined {
  const text = normalizeSearchText(query);
  if (text !== "" && shortcutSignature(query) === null) {
    const terms = text.split(" ");
    const exact = results.filter(
      (command) => commandTitle(command, text, terms).exact,
    );
    if (exact.length)
      return exact.find((command) => !command.disabled) ?? exact[0];
  }
  return results.find((command) => !command.disabled);
}
