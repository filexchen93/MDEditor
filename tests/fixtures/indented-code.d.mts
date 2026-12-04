export interface IndentedCodeLayout {
  readonly name: string;
  readonly intro: string;
  readonly first: string;
  readonly continuation: string;
  readonly blank: string;
  readonly outer: string;
  readonly proseFirst: string;
}
export const indentedCodeLayouts: readonly IndentedCodeLayout[];
export function indentedCodeFixture(layout: IndentedCodeLayout): string;
