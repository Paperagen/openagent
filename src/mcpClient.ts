import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { z } from "zod";
import { APP_VERSION, type McpServerConfig } from "./config.js";

export interface MCPTool {
  readonly server: string;
  readonly name: string;
  readonly fullName: string;
  readonly description: string;
  readonly parameters: Record<string, unknown>;
}

const McpToolSchema = z.object({
  name: z.string(),
  description: z.string().optional(),
  inputSchema: z.record(z.string(), z.unknown()).optional(),
});

const McpListToolsResultSchema = z.object({
  tools: z.array(McpToolSchema).default([]),
});

const McpContentPartSchema = z
  .object({
    type: z.string().optional(),
    text: z.string().optional(),
  })
  .passthrough();

const McpCallToolResultSchema = z.object({
  content: z.union([z.array(McpContentPartSchema), z.string()]).default([]),
  isError: z.boolean().optional(),
});

export class MCPServerConn {
  readonly name: string;
  readonly command: string;
  readonly args: string[];
  readonly extraEnv: Record<string, string>;
  private client: Client | null = null;
  private transport: StdioClientTransport | null = null;

  constructor(name: string, command: string, args: string[] = [], env: Record<string, string> = {}) {
    this.name = name;
    this.command = command;
    this.args = args;
    this.extraEnv = env;
  }

  async start(): Promise<MCPTool[]> {
    const mergedEnv: Record<string, string> = {};
    for (const [k, v] of Object.entries(process.env)) {
      if (v !== undefined) mergedEnv[k] = v;
    }
    Object.assign(mergedEnv, this.extraEnv);

    const transport = new StdioClientTransport({
      command: this.command,
      args: this.args,
      env: mergedEnv,
      stderr: "pipe",
    });
    const client = new Client(
      { name: "openagent", version: APP_VERSION },
      { capabilities: {} },
    );

    this.transport = transport;
    this.client = client;

    await client.connect(transport);
    const rawList: unknown = await client.listTools();
    const parsed = McpListToolsResultSchema.parse(rawList);

    const tools: MCPTool[] = [];
    for (const t of parsed.tools) {
      if (!t.name) continue;
      tools.push({
        server: this.name,
        name: t.name,
        fullName: `mcp__${this.name}__${t.name}`,
        description: t.description ?? `MCP tool ${t.name} from ${this.name}`,
        parameters: t.inputSchema ?? { type: "object", properties: {} },
      });
    }
    return tools;
  }

  async callTool(toolName: string, args: Record<string, unknown>): Promise<string> {
    if (!this.client) {
      throw new Error(`MCP server '${this.name}' is not running.`);
    }
    const rawRes: unknown = await this.client.callTool({
      name: toolName,
      arguments: args,
    });
    const res = McpCallToolResultSchema.parse(rawRes);
    let out: string;
    if (Array.isArray(res.content)) {
      out = res.content.map((c) => c.text ?? JSON.stringify(c)).join("\n");
    } else {
      out = String(res.content);
    }
    if (res.isError) {
      return `MCP Error: ${out}`;
    }
    return out || "(empty MCP result)";
  }

  async close(): Promise<void> {
    try {
      await this.client?.close();
    } catch {
      // Ignore close error
    }
    try {
      await this.transport?.close();
    } catch {
      // Ignore close error
    }
    this.client = null;
    this.transport = null;
  }
}

export class MCPManager {
  readonly servers = new Map<string, MCPServerConn>();
  readonly tools = new Map<string, MCPTool>();
  readonly errors = new Map<string, string>();

  async connectAll(serverConfigs: Record<string, McpServerConfig>): Promise<void> {
    for (const [name, cfg] of Object.entries(serverConfigs)) {
      if (!cfg.command) continue;
      const conn = new MCPServerConn(name, cfg.command, cfg.args, cfg.env);
      try {
        const discovered = await conn.start();
        this.servers.set(name, conn);
        for (const t of discovered) {
          this.tools.set(t.fullName, t);
        }
      } catch (err) {
        this.errors.set(name, err instanceof Error ? err.message : String(err));
        await conn.close();
      }
    }
  }

  async call(fullName: string, args: Record<string, unknown>): Promise<string> {
    const tool = this.tools.get(fullName);
    if (!tool) {
      return `Error: unknown MCP tool '${fullName}'`;
    }
    const conn = this.servers.get(tool.server);
    if (!conn) {
      return `Error: MCP server '${tool.server}' not connected`;
    }
    return conn.callTool(tool.name, args);
  }

  async closeAll(): Promise<void> {
    const conns = Array.from(this.servers.values());
    this.servers.clear();
    await Promise.all(conns.map((c) => c.close()));
  }
}
