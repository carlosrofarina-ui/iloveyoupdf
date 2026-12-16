import { pgTable, text, timestamp, integer, uuid, primaryKey, jsonb, index, uniqueIndex, bigint } from "drizzle-orm/pg-core";

/** Auth.js user (adapter columns + our password hash). */
export const users = pgTable("users", {
  id: text("id").primaryKey().$defaultFn(() => crypto.randomUUID()),
  name: text("name"),
  email: text("email").notNull(),
  emailVerified: timestamp("email_verified", { mode: "date" }),
  image: text("image"),
  passwordHash: text("password_hash"),
  /** Sessions (JWTs) issued before this are refused: set when the password is reset. */
  sessionsValidAfter: timestamp("sessions_valid_after", { mode: "date" }),
  createdAt: timestamp("created_at", { mode: "date" }).notNull().defaultNow(),
}, (t) => [uniqueIndex("users_email_idx").on(t.email)]);

/** Auth.js OAuth accounts (Google, when configured). */
export const accounts = pgTable("accounts", {
  userId: text("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  type: text("type").notNull(),
  provider: text("provider").notNull(),
  providerAccountId: text("provider_account_id").notNull(),
  refresh_token: text("refresh_token"),
  access_token: text("access_token"),
  expires_at: integer("expires_at"),
  token_type: text("token_type"),
  scope: text("scope"),
  id_token: text("id_token"),
  session_state: text("session_state"),
}, (t) => [primaryKey({ columns: [t.provider, t.providerAccountId] })]);

export const folders = pgTable("folders", {
  id: uuid("id").primaryKey().defaultRandom(),
  userId: text("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  name: text("name").notNull(),
  createdAt: timestamp("created_at", { mode: "date" }).notNull().defaultNow(),
}, (t) => [uniqueIndex("folders_user_name_idx").on(t.userId, t.name)]);

/** "Meus arquivos": results the user chose to keep. Bytes live in DATA_DIR/history/<userId>/<id>. */
export const files = pgTable("files", {
  id: uuid("id").primaryKey().defaultRandom(),
  userId: text("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  folderId: uuid("folder_id").references(() => folders.id, { onDelete: "set null" }),
  name: text("name").notNull(),
  mime: text("mime").notNull(),
  size: bigint("size", { mode: "number" }).notNull(),
  tool: text("tool"),
  /** text extracted from the file (PDF text layer / OCR result), for search */
  content: text("content").notNull().default(""),
  createdAt: timestamp("created_at", { mode: "date" }).notNull().defaultNow(),
}, (t) => [index("files_user_idx").on(t.userId, t.createdAt)]);

/** OAuth tokens for Google Drive / Dropbox (only when configured), AES-256-GCM encrypted with a key derived from AUTH_SECRET. */
export const cloudTokens = pgTable("cloud_tokens", {
  userId: text("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  provider: text("provider").notNull(),
  accessToken: text("access_token").notNull(),
  refreshToken: text("refresh_token"),
  expiresAt: timestamp("expires_at", { mode: "date" }),
}, (t) => [primaryKey({ columns: [t.userId, t.provider] })]);

export interface SignField { page: number; x: number; y: number; w: number; h: number }

/** "Pedir assinatura": one PDF, one signer reached by an unguessable link. */
export const signRequests = pgTable("sign_requests", {
  id: uuid("id").primaryKey().defaultRandom(),
  ownerId: text("owner_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  token: text("token").notNull(),
  fileName: text("file_name").notNull(),
  fields: jsonb("fields").$type<SignField[]>().notNull(),
  status: text("status").$type<"pending" | "signed">().notNull().default("pending"),
  expiresAt: timestamp("expires_at", { mode: "date" }).notNull(),
  createdAt: timestamp("created_at", { mode: "date" }).notNull().defaultNow(),
  signedAt: timestamp("signed_at", { mode: "date" }),
  signerName: text("signer_name"),
  signerIp: text("signer_ip"),
  originalSha256: text("original_sha256").notNull(),
  finalSha256: text("final_sha256"),
  /** optional: the link is e-mailed here (needs SMTP) */
  signerEmail: text("signer_email"),
  /** language of the e-mails about this request */
  locale: text("locale"),
}, (t) => [uniqueIndex("sign_requests_token_idx").on(t.token), index("sign_requests_owner_idx").on(t.ownerId)]);

/** One-time links sent by e-mail: only the SHA-256 of the token is stored. */
export const authTokens = pgTable("auth_tokens", {
  id: uuid("id").primaryKey().defaultRandom(),
  userId: text("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  kind: text("kind").$type<"verify" | "reset">().notNull(),
  tokenHash: text("token_hash").notNull(),
  expiresAt: timestamp("expires_at", { mode: "date" }).notNull(),
  usedAt: timestamp("used_at", { mode: "date" }),
  createdAt: timestamp("created_at", { mode: "date" }).notNull().defaultNow(),
}, (t) => [uniqueIndex("auth_tokens_hash_idx").on(t.tokenHash), index("auth_tokens_user_idx").on(t.userId, t.kind)]);

/** Histórico de operações: one row per finished tool run (names, sizes, options — never the bytes nor passwords). */
export const operations = pgTable("operations", {
  id: uuid("id").primaryKey().defaultRandom(),
  userId: text("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  tool: text("tool").notNull(),
  fileNames: jsonb("file_names").$type<string[]>().notNull(),
  options: jsonb("options").$type<Record<string, string>>().notNull().default({}),
  /** bytes sent (sum of inputs) and received (sum of results) */
  inputSize: bigint("input_size", { mode: "number" }).notNull().default(0),
  outputSize: bigint("output_size", { mode: "number" }).notNull().default(0),
  status: text("status").$type<"succeeded" | "partial" | "failed">().notNull(),
  /** set when a result was saved to "Meus arquivos" */
  fileId: uuid("file_id").references(() => files.id, { onDelete: "set null" }),
  createdAt: timestamp("created_at", { mode: "date" }).notNull().defaultNow(),
}, (t) => [index("operations_user_idx").on(t.userId, t.createdAt)]);
