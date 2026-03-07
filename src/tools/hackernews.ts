import type { Tool } from "../types.ts";

type HNItem = {
  title?: string;
  url?: string;
  score?: number;
  by?: string;
  id?: number;
};

const DEFAULT_COUNT = 5;
const MAX_COUNT = 15;

const tool: Tool = {
  name: "hn",
  description: "Top Hacker News stories (usage: /hn or /hn 10)",
  trigger: { type: "command" },
  async run(ctx) {
    if (ctx.kind !== "command") return;

    const requested = Number.parseInt(ctx.args[0] ?? "", 10);
    const count = Math.min(
      Number.isFinite(requested) && requested > 0 ? requested : DEFAULT_COUNT,
      MAX_COUNT,
    );

    const idsRes = await fetch("https://hacker-news.firebaseio.com/v0/topstories.json");
    if (!idsRes.ok) {
      await ctx.reply("Failed to fetch Hacker News.");
      return;
    }

    const ids = (await idsRes.json()) as number[];
    const topIds = ids.slice(0, count);

    const items = await Promise.all(
      topIds.map(async (id): Promise<HNItem> => {
        const res = await fetch(`https://hacker-news.firebaseio.com/v0/item/${id}.json`);
        return res.ok ? ((await res.json()) as HNItem) : {};
      }),
    );

    const lines = items.map((item, i) => {
      const title = item.title ?? "Untitled";
      const points = item.score ?? 0;
      const link = item.url ?? `https://news.ycombinator.com/item?id=${item.id}`;
      return `${i + 1}. ${title} (${points} pts)\n   ${link}`;
    });

    await ctx.reply(`Hacker News Top ${count}\n\n${lines.join("\n\n")}`);
  },
};

export default tool;
