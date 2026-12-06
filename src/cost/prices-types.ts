export interface ModelPrice {
  id: string;
  /** CNY per 1M input tokens */
  input: number;
  /** CNY per 1M output tokens */
  output: number;
  ctxMin?: number | null;
  ctxMax?: number | null;
  types?: unknown;
}
