export const nestedCaretJoinScenes = [
  [
    "shared item keeps later prose outside the joined quote",
    "- > **AB**\n\n  *CD*\n\n  after",
    "- > **AB**<!---->*CD*\n\n  after",
  ],
  [
    "root adopts list-quote content and lifts remaining quote blocks",
    "**AB**\n\n- > *CD*\n  >\n  > after",
    "**AB**<!---->*CD*\n>\n> after",
  ],
  [
    "root adopts task descendants without changing code payload",
    "**AB**\n\n- [x] *CD*\n\n  ~~~txt\n    code\n  ~~~",
    "**AB**<!---->*CD*\n\n~~~txt\n  code\n~~~",
  ],
  [
    "quote adopts task descendants without changing code payload",
    "> > **AB**\n\n- [x] *CD*\n\n  ~~~txt\n    code\n  ~~~",
    "> > **AB**<!---->*CD*\n> >\n> > ~~~txt\n> >   code\n> > ~~~",
  ],
  [
    "root adopts an item and its child",
    "**AB**\n\n- [ ] *CD*\n  - child",
    "**AB**<!---->*CD*\n- child",
  ],
  [
    "quote adopts an item and its child",
    "> > **AB**\n\n- [ ] *CD*\n  - child",
    "> > **AB**<!---->*CD*\n> > - child",
  ],
  [
    "quoted task adopts root task descendants",
    "> - [x] **AB**\n\n- [ ] *CD*\n  - child\n\n  later",
    "> - [x] **AB**<!---->*CD*\n>   - child\n>\n>   later",
  ],
  [
    "root task adopts quoted task descendants",
    "- [x] **AB**\n\n> - [ ] *CD*\n>   - child\n>\n>   later",
    "- [x] **AB**<!---->*CD*\n  - child\n\n  later",
  ],
  [
    "keeps another root item outside the adopted item",
    "> > **AB**\n\n- *CD*\n  - child\n- Other",
    "> > **AB**<!---->*CD*\n> > - child\n- Other",
  ],
  [
    "keeps the first links and both titles",
    '> - [x] [**AB**](one.md "first")\n>\n>   [*CD*](two.md "second")',
    '> - [x] [**AB**](one.md "first")[*CD*](two.md "second")',
  ],
  [
    "nested multiline Setext title",
    "> > **EF**\n> > **AB**\n> > ---\n> >\n> > *CD*",
    "> > ## **EF** **AB**<!---->*CD*",
  ],
  [
    "nested quote paragraphs",
    "> > **AB**\n> >\n> > *CD*",
    "> > **AB**<!---->*CD*",
  ],
  ["list continuation paragraphs", "- **AB**\n\n  *CD*", "- **AB**<!---->*CD*"],
  [
    "list quote paragraphs",
    "- > **AB**\n  >\n  > *CD*",
    "- > **AB**<!---->*CD*",
  ],
  ["quote list paragraphs", "> - **AB**\n>\n>   *CD*", "> - **AB**<!---->*CD*"],
  [
    "quoted task continuation",
    "> - [x] **AB**\n>\n>   *CD*",
    "> - [x] **AB**<!---->*CD*",
  ],
  [
    "ordered quote paragraphs",
    "9. > **AB**\n   >\n   > *CD*",
    "9. > **AB**<!---->*CD*",
  ],
  ["nested list siblings", "- - **AB**\n  - *CD*", "- - **AB**<!---->*CD*"],
  [
    "quoted ordered siblings",
    "> 9. **AB**\n> 10. *CD*",
    "> 9. **AB**<!---->*CD*",
  ],
  [
    "quoted task siblings",
    "> - [x] **AB**\n> - [ ] *CD*",
    "> - [x] **AB**<!---->*CD*",
  ],
  [
    "deeper quote into shallower quote",
    "> > **AB**\n>\n> *CD*",
    "> > **AB**<!---->*CD*",
  ],
  [
    "shallower quote into deeper quote",
    "> **AB**\n>\n> > *CD*",
    "> **AB**<!---->*CD*",
  ],
  [
    "root adopts quoted prose",
    "**AB**\n\n> *CD*\n\nTail",
    "**AB**<!---->*CD*\n\nTail",
  ],
  [
    "quote adopts root prose",
    "> **AB**\n\n*CD*\n\nTail",
    "> **AB**<!---->*CD*\n\nTail",
  ],
  [
    "task adopts nested task prose",
    "- [x] **AB**\n\n  > - [ ] *CD*",
    "- [x] **AB**<!---->*CD*",
  ],
  [
    "retains same-container continuation",
    "> > **AB**\n> >\n> > *CD*\n> > more\n> >\n> > after",
    "> > **AB**<!---->*CD*\n> > more\n> >\n> > after",
  ],
  [
    "root adopts all quote continuation lines",
    "**AB**\n\n> > *CD*\n> > more\n\nTail",
    "**AB**<!---->*CD*\nmore\n\nTail",
  ],
  [
    "quote adopts all root continuation lines",
    "> > **AB**\n\n*CD*\nmore\n\nTail",
    "> > **AB**<!---->*CD*\n> > more\n\nTail",
  ],
  [
    "nested heading keeps its level",
    "> - ### **AB** ###\n>\n>   *CD*",
    "> - ### **AB**<!---->*CD*",
  ],
  [
    "nested Setext heading keeps its level",
    "> > **AB**\n> > ---\n> >\n> > *CD*",
    "> > ## **AB**<!---->*CD*",
  ],
  [
    "right nested heading loses only heading syntax",
    "> - **AB**\n>\n>   ### *CD* ###",
    "> - **AB**<!---->*CD*",
  ],
];
