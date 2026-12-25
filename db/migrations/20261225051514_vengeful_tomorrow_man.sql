CREATE SCHEMA "market_data";
--> statement-breakpoint
CREATE TABLE "market_data"."collection" (
	"collected_at" timestamp with time zone DEFAULT now() NOT NULL,
	"date" date NOT NULL,
	"report" text NOT NULL,
	"row_count" integer NOT NULL,
	CONSTRAINT "collection_report_date_pk" PRIMARY KEY("report","date")
);
--> statement-breakpoint
CREATE TABLE "market_data"."daily_price" (
	"close" double precision NOT NULL,
	"date" date NOT NULL,
	"high" double precision NOT NULL,
	"low" double precision NOT NULL,
	"open" double precision NOT NULL,
	"symbol" text NOT NULL,
	"turnover" double precision NOT NULL,
	"volume" double precision NOT NULL,
	CONSTRAINT "daily_price_symbol_date_pk" PRIMARY KEY("symbol","date")
);
--> statement-breakpoint
CREATE TABLE "market_data"."institution_flow" (
	"date" date NOT NULL,
	"dealer" double precision NOT NULL,
	"foreign" double precision NOT NULL,
	"symbol" text NOT NULL,
	"trust" double precision NOT NULL,
	CONSTRAINT "institution_flow_symbol_date_pk" PRIMARY KEY("symbol","date")
);
--> statement-breakpoint
CREATE TABLE "market_data"."margin_balance" (
	"date" date NOT NULL,
	"margin" integer NOT NULL,
	"margin_limit" double precision NOT NULL,
	"offset" integer NOT NULL,
	"short" integer NOT NULL,
	"symbol" text NOT NULL,
	CONSTRAINT "margin_balance_symbol_date_pk" PRIMARY KEY("symbol","date")
);
--> statement-breakpoint
CREATE TABLE "market_data"."price_adjustment" (
	"date" date NOT NULL,
	"factor" double precision NOT NULL,
	"reason" text NOT NULL,
	"symbol" text NOT NULL,
	CONSTRAINT "price_adjustment_symbol_date_reason_pk" PRIMARY KEY("symbol","date","reason")
);
