import { readFile } from "node:fs/promises";
import path from "node:path";
import { AGENT_COMMAND_CATALOG } from "./catalog";
import { executeAgentCommand } from "./registry";

interface ParsedArgs {
  showList: boolean;
  showHelp: boolean;
  command: string | null;
  paramsJson: string | null;
  paramsFile: string | null;
  input: string | null;
  inputs: string[] | null;
  output: string | null;
}

function readFlagValue(argv: string[], index: number, flag: string): string {
  const value = argv[index + 1];
  if (value === undefined) {
    throw new Error(`Missing value for flag ${flag}.`);
  }
  return value;
}

function parseCliArgs(argv: string[]): ParsedArgs {
  const parsed: ParsedArgs = {
    showList: false,
    showHelp: false,
    command: null,
    paramsJson: null,
    paramsFile: null,
    input: null,
    inputs: null,
    output: null,
  };

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === undefined) continue;

    if (arg === "--list") {
      parsed.showList = true;
    } else if (arg === "--help" || arg === "-h") {
      parsed.showHelp = true;
    } else if (arg === "--params") {
      parsed.paramsJson = readFlagValue(argv, i, arg);
      i += 1;
    } else if (arg === "--params-file") {
      parsed.paramsFile = readFlagValue(argv, i, arg);
      i += 1;
    } else if (arg === "--input") {
      parsed.input = readFlagValue(argv, i, arg);
      i += 1;
    } else if (arg === "--inputs") {
      const raw = readFlagValue(argv, i, arg);
      parsed.inputs = raw
        .split(",")
        .map((item) => item.trim())
        .filter(Boolean);
      i += 1;
    } else if (arg === "--output") {
      parsed.output = readFlagValue(argv, i, arg);
      i += 1;
    } else if (!arg.startsWith("-") && parsed.command === null) {
      parsed.command = arg;
    } else {
      throw new Error(`Unknown argument "${arg}". Run with --help for usage.`);
    }
  }

  return parsed;
}

function writeJson(stream: NodeJS.WriteStream, payload: unknown): void {
  stream.write(`${JSON.stringify(payload, null, 2)}\n`);
}

function formatError(err: unknown): string {
  if (err instanceof Error) {
    return err.message;
  }
  return String(err);
}

async function resolveParams(
  parsed: ParsedArgs,
): Promise<Record<string, unknown>> {
  let params: Record<string, unknown> = {};

  if (parsed.paramsJson && parsed.paramsFile) {
    throw new Error("Use either --params or --params-file, not both.");
  }

  if (parsed.paramsJson) {
    const decoded: unknown = JSON.parse(parsed.paramsJson);
    if (!decoded || typeof decoded !== "object" || Array.isArray(decoded)) {
      throw new Error("--params must be a JSON object.");
    }
    params = decoded as Record<string, unknown>;
  } else if (parsed.paramsFile) {
    const content = await readFile(path.resolve(parsed.paramsFile), "utf8");
    const decoded: unknown = JSON.parse(content);
    if (!decoded || typeof decoded !== "object" || Array.isArray(decoded)) {
      throw new Error("--params-file must contain a JSON object.");
    }
    params = decoded as Record<string, unknown>;
  }

  if (parsed.input !== null) {
    params = { ...params, input: parsed.input };
  }
  if (parsed.inputs !== null) {
    params = { ...params, inputs: parsed.inputs };
  }
  if (parsed.output !== null) {
    params = { ...params, output: parsed.output };
  }

  return params;
}

async function main(): Promise<void> {
  let currentCommand: string | null = null;
  try {
    const parsed = parseCliArgs(process.argv.slice(2));
    currentCommand = parsed.command;

    if (parsed.showHelp || (!parsed.showList && !parsed.command)) {
      writeJson(process.stdout, {
        ok: true,
        usage:
          "bun run cli <command> [--params '<json>' | --params-file <path>] [--input <path>] [--inputs <a,b>] [--output <path>]",
        flags: {
          "--list": "Print the full command catalog as JSON.",
          "--help, -h": "Print CLI usage information as JSON.",
          "--params <json>": "Inline JSON object matching the command schema.",
          "--params-file <path>":
            "Path to a JSON file containing command params.",
          "--input <path>": "Shorthand for params.input.",
          "--inputs <a,b>": "Shorthand for comma-separated params.inputs.",
          "--output <path>": "Shorthand for params.output.",
        },
        commandCount: AGENT_COMMAND_CATALOG.length,
        commands: AGENT_COMMAND_CATALOG.map((cmd) => ({
          name: cmd.name,
          mode: cmd.mode,
          group: cmd.group,
          exampleCli: cmd.exampleCli,
        })),
      });
      return;
    }

    if (parsed.showList) {
      writeJson(process.stdout, {
        ok: true,
        commands: AGENT_COMMAND_CATALOG,
      });
      return;
    }

    if (!parsed.command) {
      throw new Error("Command name is required.");
    }

    const params = await resolveParams(parsed);
    const result = await executeAgentCommand(parsed.command, params);
    writeJson(process.stdout, {
      ok: true,
      command: parsed.command,
      result,
    });
  } catch (err) {
    writeJson(process.stderr, {
      ok: false,
      command: currentCommand,
      error: formatError(err),
    });
    process.exit(1);
  }
}

void main();
