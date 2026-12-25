CREATE SCHEMA IF NOT EXISTS "user_data";
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "user_data"."chart_note" (
	"alerts" jsonb NOT NULL,
	"drawings" jsonb NOT NULL,
	"symbol" text PRIMARY KEY NOT NULL
);
--> statement-breakpoint
CREATE TABLE "instrument" (
	"currency" text NOT NULL,
	"delay_minutes" integer DEFAULT 0 NOT NULL,
	"exchange" text NOT NULL,
	"id" text PRIMARY KEY NOT NULL,
	"market" text NOT NULL,
	"min_tick" double precision NOT NULL,
	"name" text NOT NULL,
	"source_symbol" text NOT NULL,
	"time_zone" text NOT NULL,
	"type" text NOT NULL
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "user_data"."layout" (
	"content" text NOT NULL,
	"id" text PRIMARY KEY NOT NULL,
	"kind" text,
	"name" text NOT NULL,
	"symbol" text,
	"timeframe" text,
	"updated_at" bigint NOT NULL
);
--> statement-breakpoint
CREATE TABLE "quote" (
	"change" double precision,
	"change_percent" double precision,
	"high" double precision,
	"id" text PRIMARY KEY NOT NULL,
	"last" double precision,
	"low" double precision,
	"open" double precision,
	"prev_close" double precision,
	"time" bigint,
	"volume" double precision
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "user_data"."watchlist" (
	"id" text PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"position" integer NOT NULL,
	"symbols" text[] NOT NULL
);
