CREATE TABLE "market_data"."futures_price" (
	"close" double precision NOT NULL,
	"contract" text NOT NULL,
	"date" date NOT NULL,
	"high" double precision NOT NULL,
	"low" double precision NOT NULL,
	"open" double precision NOT NULL,
	"open_interest" integer,
	"product" text NOT NULL,
	"session" text NOT NULL,
	"settlement" double precision,
	"volume" integer NOT NULL,
	CONSTRAINT "futures_price_product_date_contract_session_pk" PRIMARY KEY("product","date","contract","session")
);
--> statement-breakpoint
CREATE TABLE "market_data"."holder_distribution" (
	"date" date NOT NULL,
	"holders" integer[] NOT NULL,
	"percents" double precision[] NOT NULL,
	"symbol" text NOT NULL,
	CONSTRAINT "holder_distribution_symbol_date_pk" PRIMARY KEY("symbol","date")
);
--> statement-breakpoint
CREATE TABLE "market_data"."institution_position" (
	"date" date NOT NULL,
	"investor" text NOT NULL,
	"kind" text NOT NULL,
	"long_amount" double precision NOT NULL,
	"long_contracts" integer NOT NULL,
	"product" text NOT NULL,
	"short_amount" double precision NOT NULL,
	"short_contracts" integer NOT NULL,
	CONSTRAINT "institution_position_product_kind_date_investor_pk" PRIMARY KEY("product","kind","date","investor")
);
--> statement-breakpoint
CREATE TABLE "market_data"."large_trader_position" (
	"contract" text NOT NULL,
	"date" date NOT NULL,
	"is_institutional" boolean NOT NULL,
	"open_interest" integer NOT NULL,
	"product" text NOT NULL,
	"top10_long" integer NOT NULL,
	"top10_short" integer NOT NULL,
	"top5_long" integer NOT NULL,
	"top5_short" integer NOT NULL,
	CONSTRAINT "large_trader_position_product_date_contract_is_institutional_pk" PRIMARY KEY("product","date","contract","is_institutional")
);
--> statement-breakpoint
CREATE TABLE "market_data"."monthly_revenue" (
	"change_cumulative" double precision,
	"change_month" double precision,
	"change_year" double precision,
	"industry" text NOT NULL,
	"month" date NOT NULL,
	"revenue" double precision NOT NULL,
	"symbol" text NOT NULL,
	CONSTRAINT "monthly_revenue_symbol_month_pk" PRIMARY KEY("symbol","month")
);
--> statement-breakpoint
CREATE TABLE "market_data"."option_price" (
	"ask" double precision,
	"bid" double precision,
	"close" double precision,
	"contract" text NOT NULL,
	"date" date NOT NULL,
	"delta" double precision,
	"expires_on" date,
	"open_interest" integer NOT NULL,
	"settlement" double precision,
	"side" text NOT NULL,
	"strike" double precision NOT NULL,
	"volume" integer NOT NULL,
	CONSTRAINT "option_price_date_contract_strike_side_pk" PRIMARY KEY("date","contract","strike","side")
);
--> statement-breakpoint
CREATE TABLE "market_data"."put_call_ratio" (
	"call_open_interest" integer NOT NULL,
	"call_volume" integer NOT NULL,
	"date" date PRIMARY KEY NOT NULL,
	"put_open_interest" integer NOT NULL,
	"put_volume" integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE "user_data"."screen" (
	"conditions" jsonb NOT NULL,
	"id" text PRIMARY KEY NOT NULL,
	"name" text NOT NULL
);
--> statement-breakpoint
CREATE TABLE "market_data"."screen_metric" (
	"metrics" jsonb NOT NULL,
	"symbol" text PRIMARY KEY NOT NULL
);
--> statement-breakpoint
CREATE TABLE "market_data"."valuation" (
	"date" date NOT NULL,
	"dividend_yield" double precision,
	"pb_ratio" double precision,
	"pe_ratio" double precision,
	"symbol" text PRIMARY KEY NOT NULL
);
