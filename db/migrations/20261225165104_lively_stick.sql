CREATE TABLE "market_data"."saved_report" (
	"checked_at" bigint NOT NULL,
	"kind" text NOT NULL,
	"rows" jsonb NOT NULL,
	"symbol" text NOT NULL,
	CONSTRAINT "saved_report_symbol_kind_pk" PRIMARY KEY("symbol","kind")
);
