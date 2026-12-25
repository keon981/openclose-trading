/** A metric within a range, either end of which may be open. */
export interface ScreenCondition {
  max: number | null;
  metric: string;
  min: number | null;
}
