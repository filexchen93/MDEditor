export interface ContinuationCase {
  readonly id: string;
  readonly source: string;
  readonly tokens: readonly string[];
}
export const continuationCases: readonly ContinuationCase[];
