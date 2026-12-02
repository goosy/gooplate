# gooplate Design

[中文](./design.zh-cn.md) · [Specification](./spec.md)

This document explains how gooplate is built: its modules, data structures and algorithms, and the reasons behind the main decisions. What gooplate does (the template syntax, the expression language and the error behaviour) is specified in the [specification](./spec.md). References such as "Spec §4.2" point there.

## Contents

1. [Modules](#1-modules)
2. [Node tree (Goonode)](#2-node-tree-goonode)
3. [Parser](#3-parser)
4. [Renderer](#4-renderer)
5. [Design decisions](#5-design-decisions)
6. [Build and distribution](#6-build-and-distribution)

## 1. Modules

| File | Role |
|---|---|
| `src/gooparse.js` | Scanner and parser: finds placeholders, classifies them, validates expressions, builds the tree. Exports `parse_to_dom`. |
| `src/converter.js` | Renderer: a tree-walking interpreter over acorn's AST. Exports `convert` and `convert_rules`, and holds the built-in globals. |
| `src/index.js` | Re-exports the public API. |

## 2. Node tree (Goonode)

Every node has `type` and usually `text` (the trimmed placeholder content). Container nodes have `contents` and a `parents` link to their container.

| `type` | Fields | Notes |
|---|---|---|
| `root` | `text: ""`, `contents` | the tree returned by `parse_to_dom` |
| `raw` | `text`, `contents: []`, `range` | literal text between placeholders; may be empty |
| `expression` | `text`, `expression`, `contents: []`, `range` | `expression` is the acorn AST node |
| `ifs` | `text`, `contents`, `range`, `parents` | wraps one `if`, any `elseif`s and an optional `else`, as siblings |
| `if` | `expression`, `contents`, `parents` | the first branch; it has no `range` or `text` of its own, the `ifs` node holds them |
| `elseif` / `else` | `text`, `expression` (elseif only), `contents`, `range`, `parents` | |
| `for` | `text`, `expression`, `contents`, `range`, `parents` | `expression` is the `in` expression; for `key, value` its `left` is rewritten to a two-element array of identifiers |

Comment, `endif` and `endfor` placeholders produce no node.

`range` is `[range_left, content_left, content_right, range_right]`, offsets into the template:

- `range_left` … `range_right` is the whole placeholder, including any whitespace consumed by an extended delimiter;
- `content_left` … `content_right` is the content between the delimiters.

For a `raw` node, the two outer values equal the two inner ones.

## 3. Parser

The scanner runs two global regular expressions over the template:

```js
const reg_left  = /((\r?\n)[ \t]*)+_\{\{(?!_)|[ \t]*\{\{_|\{\{/g;
const reg_right = /_\}\}[ \t]*|\}\}_([ \t]*(\r?\n))+|\}\}/g;
```

For each opening match, it emits the raw text since the previous placeholder, finds the next closing match, and hands the content to the classifier. Overlapping whitespace between a `}}_` and the next `_{{` is clipped. Out-of-order or missing delimiters raise the pairing error with the offending position.

The classifier ([Spec §4.2](./spec.md#42-classifying-the-content)) turns content into a node, and parses expressions with `acorn.parse`, then validates them with the whitelist function `is_limited_expression`. Validation is recursive and happens entirely at parse time, so the renderer can assume a well-formed AST.

Block structure is built with a cursor (`current_node`) that acts as a stack:

- `if` pushes an `ifs` node and moves into its first `if` branch;
- `elseif` / `else` pop out of the current branch and push a sibling branch;
- `endif` pops twice (out of the branch, then out of `ifs`);
- `for` pushes, `endfor` pops;
- `raw` and `expression` nodes are appended to the current container.

At the end the cursor must be back at the root.

The parser keeps the document and cursor in module-level variables. This is safe because parsing is synchronous and not reentrant.

## 4. Renderer

`convert_dom` walks a container's `contents` and concatenates the output of each child. `compute_es_expression` evaluates an acorn node recursively, one branch per node type. It never calls `eval` or `Function`; a template reaches arbitrary code only through functions it is given ([Spec §1](./spec.md#1-scope)).

Name lookup builds `{...globals, ...tags}` on each identifier access. This keeps the lookup rules simple at the cost of copying the tags for every name read; for the template sizes gooplate targets this is negligible.

## 5. Design decisions

- **acorn plus a whitelist, not a hand-written expression parser.** Reusing a real JavaScript parser gives exact JavaScript syntax and precise error positions for free. The whitelist keeps the evaluator small and turns every unsupported construct into a clear syntax error at parse time.
- **An interpreter, not `new Function`.** Evaluating the AST directly keeps name resolution under gooplate's control (only tags and built-ins are visible) and works in environments that forbid dynamic code. It is not a security boundary ([Spec §1](./spec.md#1-scope)).
- **Parse everything before rendering anything.** Syntax errors surface regardless of which branches a given set of tags would take, and a failed parse leaves the tags untouched.
- **No template cache.** `convert` parses on every call, including once per rule in `convert_rules`. Templates are expected to be small; callers that render one template many times could cache `parse_to_dom`'s output, but no public API renders a pre-parsed tree yet.
- **Whitespace control in the delimiters.** Expressing trimming as part of `{{` / `}}` keeps it visible where it happens and needs no separate configuration.

## 6. Build and distribution

- Source is ES modules under `src/`. The only runtime dependency is `acorn`.
- `pnpm build` bundles with rolldown into `lib/index.js` (ESM) and `lib/index.cjs` (CommonJS), generates `lib/index.d.ts` from the JSDoc with `tsc`, and writes `lib/mod.ts` for Deno.
- Published to npm as `gooplate` and to JSR as `@fdcn/gooplate`.
- Tests use `node:test`: `test/test.js` covers rendering, `test/gooparse.test.js` covers the node tree. Run them with `pnpm test`.

