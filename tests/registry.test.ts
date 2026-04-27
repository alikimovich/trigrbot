import { describe, expect, test } from "bun:test";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { resolve } from "node:path";
import { loadTools } from "../src/registry.ts";

async function makeFixtureDir(files: Record<string, string>): Promise<string> {
  const dir = await mkdtemp(resolve(tmpdir(), "trigrbot-tools-"));
  await mkdir(dir, { recursive: true });
  for (const [name, content] of Object.entries(files)) {
    await writeFile(resolve(dir, name), content, "utf8");
  }
  return dir;
}

const validTool = (name: string) => `
export default {
  name: "${name}",
  description: "test tool",
  trigger: { type: "command" },
  async run() {},
};
`;

describe("registry", () => {
  test("loads valid default-export tools from a fixture directory", async () => {
    const dir = await makeFixtureDir({
      "alpha.ts": validTool("alpha"),
      "beta.ts": validTool("beta"),
    });
    try {
      const registry = await loadTools(dir);
      expect(registry.size).toBe(2);
      expect(registry.get("alpha")?.name).toBe("alpha");
      expect(registry.get("beta")?.name).toBe("beta");
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  test("ignores files without a default export", async () => {
    const dir = await makeFixtureDir({
      "noexport.ts": "export const noop = 1;\n",
      "good.ts": validTool("good"),
    });
    try {
      const registry = await loadTools(dir);
      expect(registry.size).toBe(1);
      expect(registry.has("good")).toBe(true);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  test("throws when a tool is missing run()", async () => {
    const dir = await makeFixtureDir({
      "broken.ts": `
export default {
  name: "broken",
  description: "no run",
  trigger: { type: "command" },
};
`,
    });
    try {
      await expect(loadTools(dir)).rejects.toThrow(/missing run/);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  test("dedupes tools with the same name (last write wins)", async () => {
    const dir = await makeFixtureDir({
      "a.ts": validTool("dup"),
      "b.ts": validTool("dup"),
    });
    try {
      const registry = await loadTools(dir);
      expect(registry.size).toBe(1);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
});
