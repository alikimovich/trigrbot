import type { Database } from "bun:sqlite";

type Sender = (text: string) => Promise<void>;

export function replayPendingReminders(db: Database, send: Sender): void {
  const pending = db
    .query<{
      id: number;
      message: string;
      due_at_ms: number;
    }, []>(
      "SELECT id, message, due_at_ms FROM reminders WHERE sent_at_ms IS NULL",
    )
    .all();

  for (const reminder of pending) {
    const delay = Math.max(reminder.due_at_ms - Date.now(), 0);
    setTimeout(async () => {
      await send(`⏰ Reminder: ${reminder.message}`);
      db.prepare("UPDATE reminders SET sent_at_ms = ? WHERE id = ?").run(Date.now(), reminder.id);
    }, delay);
  }
}
