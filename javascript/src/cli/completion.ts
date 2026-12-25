// `calmlens completion <shell>`: a script that completes commands and their options, written from
// the same table as the help.
import { CLI_COMMANDS, commandOptions, commandSummary } from "./help";

export const COMPLETION_SHELLS = ["bash", "zsh", "fish"] as const;
export type CompletionShell = (typeof COMPLETION_SHELLS)[number];

/** Subcommands and fixed arguments, completed after a command's name. */
const ARGUMENTS: Partial<Record<(typeof CLI_COMMANDS)[number], readonly string[]>> = {
  comments: ["import"],
  media: ["import"],
  keys: ["create"],
  completion: COMPLETION_SHELLS,
};

const wordsFor = (command: (typeof CLI_COMMANDS)[number]) =>
  [...(ARGUMENTS[command] ?? []), ...commandOptions(command).map(({ name }) => `--${name}`)].join(
    " ",
  );

const bash = () => `_calmlens() {
  local current="\${COMP_WORDS[COMP_CWORD]}" words
  if [ "$COMP_CWORD" -eq 1 ]; then
    words="${CLI_COMMANDS.join(" ")} help"
  else
    case "\${COMP_WORDS[1]}" in
${CLI_COMMANDS.map((command) => `      ${command}) words="${wordsFor(command)}" ;;`).join("\n")}
      help) words="${CLI_COMMANDS.join(" ")}" ;;
    esac
  fi
  COMPREPLY=($(compgen -W "$words" -- "$current"))
}
complete -o default -F _calmlens calmlens
`;

/** Single-quoted for zsh and fish, whose escapes differ: neither text here has a backslash. */
const quote = (text: string, escaped: string) => `'${text.replaceAll("'", escaped)}'`;

const zsh = () => `#compdef calmlens
_calmlens() {
  if (( CURRENT == 2 )); then
    local -a commands=(
${CLI_COMMANDS.map((command) => `      ${quote(`${command}:${commandSummary(command)}`, "'\\''")}`).join("\n")}
    )
    _describe command commands
    return
  fi
  case "$words[2]" in
${CLI_COMMANDS.map((command) => `    ${command}) compadd -- ${wordsFor(command)} ;;`).join("\n")}
    help) compadd -- ${CLI_COMMANDS.join(" ")} ;;
  esac
  _files
}
if [ "$funcstack[1]" = "_calmlens" ]; then _calmlens "$@"; else compdef _calmlens calmlens; fi
`;

const fish = () =>
  [
    "complete -c calmlens -n __fish_use_subcommand -f",
    ...CLI_COMMANDS.flatMap((command) => [
      `complete -c calmlens -n __fish_use_subcommand -f -a ${command} -d ${quote(commandSummary(command), "\\'")}`,
      ...(ARGUMENTS[command]?.length
        ? [
            `complete -c calmlens -n '__fish_seen_subcommand_from ${command}' -a '${ARGUMENTS[command]!.join(" ")}'`,
          ]
        : []),
      ...commandOptions(command).map(
        ({ name, takesValue }) =>
          `complete -c calmlens -n '__fish_seen_subcommand_from ${command}' -l ${name}${takesValue ? " -r" : ""}`,
      ),
    ]),
    "",
  ].join("\n");

export const completionScript = (shell: CompletionShell): string => ({ bash, zsh, fish })[shell]();
