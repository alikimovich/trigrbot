import { describe, expect, test } from "bun:test";
import {
  isNonInteractiveMode,
  mergeEnv,
  parseEnvExample,
  parseEnvFile,
} from "../scripts/setup.ts";

describe("setup helpers", () => {
  test("parseEnvFile reads simple key=value lines", () => {
    const content = `
# comment
TELEGRAM_BOT_TOKEN=abc
ALLOWED_TELEGRAM_USERS=1,2,3
EMPTY=
`.trim();
    const map = parseEnvFile(content);
    expect(map.get("TELEGRAM_BOT_TOKEN")).toBe("abc");
    expect(map.get("ALLOWED_TELEGRAM_USERS")).toBe("1,2,3");
    expect(map.get("EMPTY")).toBe("");
  });

  test("parseEnvFile strips inline comments and surrounding quotes", () => {
    const content = `FOO=bar # not part of value\nQUOTED="hello"\n`;
    const map = parseEnvFile(content);
    expect(map.get("FOO")).toBe("bar");
    expect(map.get("QUOTED")).toBe("hello");
  });

  test("parseEnvExample preserves inline comment for re-emission", () => {
    const content = `PORT=3000 # default port\nGITHUB_TOKEN=\n`;
    const map = parseEnvExample(content);
    expect(map.get("PORT")?.value).toBe("3000");
    expect(map.get("PORT")?.comment).toBe("default port");
    expect(map.get("GITHUB_TOKEN")?.value).toBe("");
  });

  test("mergeEnv adds missing keys and fills empty existing keys, never overwrites set values", () => {
    const existing = new Map([
      ["TELEGRAM_BOT_TOKEN", "existing-token"],
      ["EMPTY_KEY", ""],
    ]);
    const incoming = new Map([
      ["TELEGRAM_BOT_TOKEN", "new-token"],
      ["EMPTY_KEY", "filled"],
      ["NEW_KEY", "new-value"],
    ]);
    const { merged, added, updated } = mergeEnv(existing, incoming);
    expect(merged.get("TELEGRAM_BOT_TOKEN")).toBe("existing-token");
    expect(merged.get("EMPTY_KEY")).toBe("filled");
    expect(merged.get("NEW_KEY")).toBe("new-value");
    expect(added).toEqual(["NEW_KEY"]);
    expect(updated).toEqual(["EMPTY_KEY"]);
  });

  test("mergeEnv ignores empty incoming values", () => {
    const existing = new Map<string, string>();
    const incoming = new Map([["FOO", ""]]);
    const { merged, added, updated } = mergeEnv(existing, incoming);
    expect(merged.size).toBe(0);
    expect(added).toEqual([]);
    expect(updated).toEqual([]);
  });

  test("isNonInteractiveMode honors flag, env vars, and TTY", () => {
    expect(isNonInteractiveMode({ nonInteractive: true }, {}, true)).toBe(true);
    expect(isNonInteractiveMode({ nonInteractive: false }, { CI: "true" }, true)).toBe(true);
    expect(isNonInteractiveMode({ nonInteractive: false }, { AGENT: "true" }, true)).toBe(true);
    expect(isNonInteractiveMode({ nonInteractive: false }, {}, false)).toBe(true);
    expect(isNonInteractiveMode({ nonInteractive: false }, {}, true)).toBe(false);
  });
});
