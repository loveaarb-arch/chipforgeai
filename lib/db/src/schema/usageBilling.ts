import { pgTable, text, jsonb, timestamp, index } from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod/v4";

// Catalog/entitlements remain authoritative in RevenueCat. These rows contain
// only application consumption, fulfillment idempotency, and owner assumptions.
export const usageSettingsTable = pgTable("usage_settings", {
  id: text("id").primaryKey(),
  data: jsonb("data").notNull(),
});
export const usageAccountsTable = pgTable("usage_accounts", {
  userId: text("user_id").primaryKey(),
  data: jsonb("data").notNull(),
});
export const usageEventsTable = pgTable("usage_events", {
  id: text("id").primaryKey(),
  userId: text("user_id").notNull(),
  kind: text("kind").notNull(),
  status: text("status").notNull(),
  data: jsonb("data").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, table => [
  index("usage_events_account_time").on(table.userId, table.createdAt),
  index("usage_events_status").on(table.status),
]);
export const insertUsageEventSchema = createInsertSchema(usageEventsTable).omit({ createdAt: true });
export type UsageEventInsert = z.infer<typeof insertUsageEventSchema>;
export type UsageEvent = typeof usageEventsTable.$inferSelect;
