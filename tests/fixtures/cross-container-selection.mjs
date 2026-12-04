export const crossContainerScenes = [
  [
    "root code to checked task prose",
    "```js\nABCD\n```\n\n> - [x] *EFGH*",
    "```js\nAB\n```\n\n> - [x] *GH*",
  ],
  [
    "root code to later checked task code",
    "```js\nABCD\n```\n\n> - [x] selected\n>\n>   ~~~py\n>   EFGH\n>   ~~~",
    "```js\nAB\n```\n\n> - [x] \n>\n>   ~~~py\n>   GH\n>   ~~~",
  ],
  [
    "root prose to code below a task and nested list",
    "**ABCD**\n\n- [x] selected\n\n  - selected\n\n    ~~~py\n    EFGH\n    ~~~",
    "**AB**\n\n- [x] \n\n  - ~~~py\n    GH\n    ~~~",
  ],
  [
    "root prose to later list quote list code",
    "**ABCD**\n\n- selected\n\n  > - selected\n  >\n  >   ~~~py\n  >   EFGH\n  >   ~~~",
    "**AB**\n\n- > - ~~~py\n  >   GH\n  >   ~~~",
  ],
  [
    "deeper quoted code to shallower code",
    "> > ```js\n> > ABCD\n> > ```\n>\n> ~~~py\n> EFGH\n> ~~~",
    "> > ```js\n> > AB\n> > ```\n>\n> ~~~py\n> GH\n> ~~~",
  ],
  [
    "root code to quoted heading",
    "```js\nABCD\n```\n\n> ## *EFGH*",
    "```js\nAB\n```\n\n> ## *GH*",
  ],
  [
    "root prose to ordered code",
    "**ABCD**\n\n> 10. selected\n>\n>     ~~~py\n>     EFGH\n>     ~~~",
    "**AB**\n\n> 10. ~~~py\n>     GH\n>     ~~~",
  ],
  [
    "quoted code to root prose",
    "> ```js\n> ABCD\n> ```\n\n*EFGH*",
    "> ```js\n> AB\n> ```\n\n*GH*",
  ],
  [
    "root code to quoted prose",
    "```js\nABCD\n```\n\n> *EFGH*",
    "```js\nAB\n```\n\n> *GH*",
  ],
  [
    "quoted prose to root code",
    "> **ABCD**\n\n```py\nEFGH\n```",
    "> **AB**\n\n```py\nGH\n```",
  ],
  [
    "root prose to quoted code",
    "**ABCD**\n\n> ```py\n> EFGH\n> ```",
    "**AB**\n\n> ```py\n> GH\n> ```",
  ],
  [
    "quoted code to root code",
    "> ```js\n> ABCD\n> ```\n\n~~~py\nEFGH\n~~~",
    "> ```js\n> AB\n> ```\n\n~~~py\nGH\n~~~",
  ],
  [
    "root code to quoted code",
    "```js\nABCD\n```\n\n> ~~~py\n> EFGH\n> ~~~",
    "```js\nAB\n```\n\n> ~~~py\n> GH\n> ~~~",
  ],
  [
    "quoted code to deeper quoted code",
    "> ```js\n> ABCD\n> ```\n>\n> > ~~~py\n> > EFGH\n> > ~~~",
    "> ```js\n> AB\n> ```\n>\n> > ~~~py\n> > GH\n> > ~~~",
  ],
  [
    "root prose to later list code",
    "**ABCD**\n\n- selected\n\n  ```py\n  EFGH\n  ```",
    "**AB**\n\n- ```py\n  GH\n  ```",
  ],
  [
    "sibling list code blocks",
    "- ```js\n  ABCD\n  ```\n\n- selected\n\n  ~~~py\n  EFGH\n  ~~~",
    "- ```js\n  AB\n  ```\n\n- ~~~py\n  GH\n  ~~~",
  ],
  [
    "root prose to task-first formula",
    "**ABCD**\n\n> - [x] $$\n>   EFGH\n>   $$",
    "**AB**\n\n> - [x] $$\n>   GH\n>   $$",
  ],
  [
    "quoted formula to root prose",
    "> $$\n> ABCD\n> $$\n\n*EFGH*",
    "> $$\n> AB\n> $$\n\n*GH*",
  ],
  [
    "root table to quoted prose",
    "| H | N |\n| --- | ---: |\n| **ABCD** | 1 |\n\n> *EFGH*",
    "| H | N |\n| --- | ---: |\n| **AB** |  |\n\n> *GH*",
  ],
  [
    "root prose to quoted table",
    "**ABCD**\n\n> | H | N |\n> | --- | ---: |\n> | A | *EFGH* |",
    "**AB**\n\n> |  |  |\n> | --- | ---: |\n> |  | *GH* |",
  ],
];
