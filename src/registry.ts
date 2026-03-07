import { readdir } from "node:fs/promises";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import type { Tool } from "./types.ts";

export type ToolRegistry = Map<string, Tool>;

function validateTool(tool: Tool): void {
  if (!tool.name || typeof tool.name !== "string") {
    throw new Error("Tool is missing a valid name");
  }
  if (typeof tool.run !== "function") {
    throw new Error(`Tool ${tool.name} is missing run()`);
  }
}

export async function loadTools(
  toolsDir = resolve(process.cwd(), "src", "tools"),
): Promise<ToolRegistry> {
  const entries = await readdir(toolsDir);
  const files = entries.filter((entry) => entry.endsWith(".ts")).sort();
  const registry: ToolRegistry = new Map();

  for (const file of files) {
    const absPath = resolve(toolsDir, file);
    const moduleUrl = pathToFileURL(absPath).href;
    const mod = (await import(moduleUrl)) as { default?: Tool };

    if (!mod.default) {
      continue;
    }

    validateTool(mod.default);
    registry.set(mod.default.name, mod.default);
  }

  return registry;
}
