# Design

> Draft without direction. These are neutral defaults, not a brand. Fill in the first section before you ship.

## Your product

- **Who uses it, and for what decision:** not decided
- **Three words for its character:** not decided
- **Brand colors and typeface:** not decided

## Current defaults

| Part                   | Value                                                |
| ---------------------- | ---------------------------------------------------- |
| Energy, rhythm, motion | 1, 1, 1: calm, uniform, no animation                 |
| Accent                 | One blue, for the main action and the current page   |
| Neutrals               | Slate                                                |
| Typeface               | The system font, so nothing is downloaded            |
| Corners                | 6 pixels for controls, 8 for panels                  |
| Shadow                 | Dialogs only, because only they float above the page |
| Light and dark         | Follows the device                                   |

## Change the look

Everything is in `src/styles/tokens.css`. Each color has a light and a dark value in `light-dark()`. Components use only these names, so a new palette needs no other change.

Set `data-theme="light"` or `data-theme="dark"` on the `<html>` element to fix one theme.

After a change, check these pairs in both themes:

| Pair                                                                             | Minimum contrast |
| -------------------------------------------------------------------------------- | ---------------- |
| `--color-text` and `--color-text-quiet` on `--color-page` and `--color-surface`  | 4.5:1            |
| `--color-on-accent` on `--color-accent`, `--color-on-danger` on `--color-danger` | 4.5:1            |
| `--color-control` on `--color-surface`                                           | 3:1              |
