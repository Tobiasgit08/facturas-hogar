import {
  pgTable,
  serial,
  text,
  integer,
  bigint,
  boolean,
  varchar,
  date,
  timestamp,
  index,
} from "drizzle-orm/pg-core";

export const appSettings = pgTable("app_settings", {
  id: integer("id").primaryKey().default(1),
  cycleStartDay: integer("cycle_start_day").notNull().default(20),
  cycleEndDay: integer("cycle_end_day").notNull().default(15),
  autoSyncOnOpen: boolean("auto_sync_on_open").notNull().default(true),
  autoEmailEnabled: boolean("auto_email_enabled").notNull().default(false),
  recipientEmail: text("recipient_email"),
  ccEmail: text("cc_email"),
  autoEmailDay: integer("auto_email_day").notNull().default(15),
  sendWhenAllArrived: boolean("send_when_all_arrived").notNull().default(true),
  updatedAt: timestamp("updated_at", { withTimezone: true })
    .defaultNow()
    .notNull(),
});

export const services = pgTable("services", {
  id: serial("id").primaryKey(),
  name: text("name").notNull(),
  senderQuery: text("sender_query"),
  keywords: text("keywords"),
  expectedDay: integer("expected_day"),
  active: boolean("active").notNull().default(true),
  createdAt: timestamp("created_at", { withTimezone: true })
    .defaultNow()
    .notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true })
    .defaultNow()
    .notNull(),
});

export const billingCycles = pgTable("billing_cycles", {
  id: serial("id").primaryKey(),
  yearMonth: varchar("year_month", { length: 7 }).notNull().unique(),
  label: text("label").notNull(),
  startDate: date("start_date").notNull(),
  endDate: date("end_date").notNull(),
  lastSyncedAt: timestamp("last_synced_at", { withTimezone: true }),
  summarySentAt: timestamp("summary_sent_at", { withTimezone: true }),
  summarySentTo: text("summary_sent_to"),
  createdAt: timestamp("created_at", { withTimezone: true })
    .defaultNow()
    .notNull(),
});

export const bills = pgTable(
  "bills",
  {
    id: serial("id").primaryKey(),
    cycleId: integer("cycle_id")
      .notNull()
      .references(() => billingCycles.id, { onDelete: "cascade" }),
    serviceId: integer("service_id").references(() => services.id, {
      onDelete: "set null",
    }),
    serviceName: text("service_name").notNull(),
    gmailMessageId: text("gmail_message_id").unique(),
    gmailSubject: text("gmail_subject"),
    gmailFrom: text("gmail_from"),
    gmailReceivedAt: timestamp("gmail_received_at", { withTimezone: true }),
    amountCents: bigint("amount_cents", { mode: "number" }).notNull(),
    dueDate: date("due_date"),
    secondDueDate: date("second_due_date"),
    source: varchar("source", { length: 20 }).notNull().default("manual"),
    confidence: varchar("confidence", { length: 10 }).notNull().default("high"),
    status: varchar("status", { length: 20 }).notNull().default("pending"),
    notes: text("notes"),
    createdAt: timestamp("created_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (table) => [
    index("bills_cycle_id_idx").on(table.cycleId),
    index("bills_service_id_idx").on(table.serviceId),
  ]
);

export type AppSettings = typeof appSettings.$inferSelect;
export type Service = typeof services.$inferSelect;
export type NewService = typeof services.$inferInsert;
export type BillingCycle = typeof billingCycles.$inferSelect;
export type Bill = typeof bills.$inferSelect;
export type NewBill = typeof bills.$inferInsert;
