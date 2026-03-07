import { mkdir, writeFile } from "node:fs/promises";
import { resolve } from "node:path";

const rawName = process.argv[2];
if (!rawName) {
  console.error("Usage: bun run create-tool <name>");
  process.exit(1);
}

const safeName = rawName
  .toLowerCase()
  .trim()
  .replace(/[^a-z0-9-]/g, "-")
  .replace(/-+/g, "-")
  .replace(/^-|-$/g, "");

if (!safeName) {
  console.error("Tool name must contain at least one alphanumeric character.");
  process.exit(1);
}

const toolsDir = resolve(process.cwd(), "src", "tools");
const filePath = resolve(toolsDir, `${safeName}.ts`);
const template = `import type { Tool } from "../types.ts";

const tool: Tool = {
  name: "${safeName}",
  description: "Describe what this tool does",
  trigger: { type: "command" },
  async run(ctx) {
    if (ctx.kind !== "command") {
      return;
    }

    await ctx.reply("Hello from /${safeName}");
  },
};

export default tool;
`;

await mkdir(toolsDir, { recursive: true });
await writeFile(filePath, template, { flag: "wx" });
console.log(`Created ${filePath}`);
