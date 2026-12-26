CREATE TABLE "market_data"."saved_bar" (
	"close" double precision NOT NULL,
	"date" date NOT NULL,
	"high" double precision NOT NULL,
	"is_adjusted" boolean NOT NULL,
	"low" double precision NOT NULL,
	"open" double precision NOT NULL,
	"symbol" text NOT NULL,
	"volume" double precision NOT NULL,
	CONSTRAINT "saved_bar_symbol_is_adjusted_date_pk" PRIMARY KEY("symbol","is_adjusted","date")
);
--> statement-breakpoint
CREATE TABLE "market_data"."saved_series" (
	"checked_at" bigint NOT NULL,
	"is_adjusted" boolean NOT NULL,
	"source" text NOT NULL,
	"symbol" text NOT NULL,
	CONSTRAINT "saved_series_symbol_is_adjusted_pk" PRIMARY KEY("symbol","is_adjusted")
);
--> statement-breakpoint
ALTER TABLE "market_data"."saved_bar" ADD CONSTRAINT "saved_bar_symbol_is_adjusted_saved_series_symbol_is_adjusted_fk" FOREIGN KEY ("symbol","is_adjusted") REFERENCES "market_data"."saved_series"("symbol","is_adjusted") ON DELETE cascade ON UPDATE no action;