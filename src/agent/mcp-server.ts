import { z } from "zod";
import { executeAgentCommand, listAgentCommands } from "./registry";

interface JsonRpcRequest {
  jsonrpc?: string;
  id?: string | number | null;
  method?: string;
  params?: Record<string, unknown>;
}

interface JsonRpcSuccess {
  jsonrpc: "2.0";
  id: string | number | null;
  result: unknown;
}

interface JsonRpcError {
  jsonrpc: "2.0";
  id: string | number | null;
  error: {
    code: number;
    message: string;
  };
}

function send(message: JsonRpcSuccess | JsonRpcError): void {
  process.stdout.write(`${JSON.stringify(message)}\n`);
}

function formatError(err: unknown): string {
  if (err instanceof Error) {
    return err.message;
  }
  return String(err);
}

function buildToolList() {
  return listAgentCommands().map((cmd) => ({
    name: cmd.meta.name,
    description: cmd.meta.description,
    inputSchema: z.toJSONSchema(cmd.inputSchema),
  }));
}

async function handleMessage(rawLine: string): Promise<void> {
  const trimmed = rawLine.trim();
  if (!trimmed) {
    return;
  }

  let request: JsonRpcRequest;
  try {
    const parsed: unknown = JSON.parse(trimmed);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      send({
        jsonrpc: "2.0",
        id: null,
        error: { code: -32600, message: "Invalid Request" },
      });
      return;
    }
    request = parsed as JsonRpcRequest;
  } catch {
    send({
      jsonrpc: "2.0",
      id: null,
      error: { code: -32700, message: "Parse error" },
    });
    return;
  }

  const hasId = Object.prototype.hasOwnProperty.call(request, "id");
  const id = hasId ? (request.id ?? null) : null;
  const method = request.method;

  if (typeof method !== "string" || method.length === 0) {
    if (hasId) {
      send({
        jsonrpc: "2.0",
        id,
        error: { code: -32600, message: "Invalid Request" },
      });
    }
    return;
  }

  if (method === "notifications/initialized" || !hasId) {
    return;
  }

  if (method === "initialize") {
    send({
      jsonrpc: "2.0",
      id,
      result: {
        protocolVersion: "2024-11-05",
        capabilities: { tools: {} },
        serverInfo: { name: "pdf-studio-mcp", version: "1.0.0" },
      },
    });
    return;
  }

  if (method === "ping") {
    send({
      jsonrpc: "2.0",
      id,
      result: {},
    });
    return;
  }

  if (method === "tools/list") {
    send({
      jsonrpc: "2.0",
      id,
      result: {
        tools: buildToolList(),
      },
    });
    return;
  }

  if (method === "tools/call") {
    const toolName = request.params?.name;
    const args = request.params?.arguments ?? {};
    if (typeof toolName !== "string" || toolName.length === 0) {
      send({
        jsonrpc: "2.0",
        id,
        result: {
          isError: true,
          content: [{ type: "text", text: "Missing tool name." }],
        },
      });
      return;
    }

    try {
      const result = await executeAgentCommand(toolName, args);
      send({
        jsonrpc: "2.0",
        id,
        result: {
          content: [{ type: "text", text: JSON.stringify(result, null, 2) }],
        },
      });
    } catch (err) {
      send({
        jsonrpc: "2.0",
        id,
        result: {
          isError: true,
          content: [{ type: "text", text: formatError(err) }],
        },
      });
    }
    return;
  }

  send({
    jsonrpc: "2.0",
    id,
    error: { code: -32601, message: `Method not found: ${method}` },
  });
}

function startStdioServer(): void {
  const decoder = new TextDecoder();
  let buffer = "";
  let queue: Promise<void> = Promise.resolve();

  const enqueueLine = (line: string) => {
    queue = queue.then(() => handleMessage(line));
  };

  process.stdin.on("data", (chunk: Buffer | string) => {
    buffer +=
      typeof chunk === "string"
        ? chunk
        : decoder.decode(chunk, { stream: true });
    let newlineIdx = buffer.indexOf("\n");
    while (newlineIdx !== -1) {
      const line = buffer.slice(0, newlineIdx);
      buffer = buffer.slice(newlineIdx + 1);
      enqueueLine(line);
      newlineIdx = buffer.indexOf("\n");
    }
  });

  process.stdin.on("end", () => {
    const trailing = buffer + decoder.decode();
    if (trailing.trim()) {
      enqueueLine(trailing);
    }
  });

  process.stdin.resume();
}

startStdioServer();
