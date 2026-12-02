# gooplate Specification

[中文](./spec.zh-cn.md) · [Design](./design.md)

This document specifies what gooplate does. How it is built is described in the [design document](./design.md). This document describes the code on `master` after v1.1.3, including the short-circuit evaluation change that has not been released yet.

The [README](../README.md) is the user guide. This document is the reference: where the two differ in detail, this one is authoritative.

## Contents

1. [Scope](#1-scope)
2. [Public API](#2-public-api)
3. [Processing model](#3-processing-model)
4. [Template syntax](#4-template-syntax)
5. [Expression language](#5-expression-language)
6. [Directives](#6-directives)
7. [Errors](#7-errors)

## 1. Scope

gooplate turns a template string and a dictionary of values (the *tags*) into a string. Placeholders in the template hold a restricted subset of JavaScript expressions, plus `if` and `for` directives.

Goals:

- Plain text in, plain text out. gooplate knows nothing about HTML, Markdown or any other format.
- Expressions read like JavaScript and follow JavaScript semantics where they are supported.
- Templates stay readable: extended delimiters control the whitespace and line breaks around a placeholder.
- Small: one runtime dependency (`acorn`), no compile step for templates.

Non-goals:

- **No escaping.** Values are inserted as `String(value)`. Escaping for HTML, shell, SQL and so on is the caller's job.
- **No sandbox.** Templates must be trusted. An expression can reach `Function` through `Object.constructor` and run arbitrary code, for example `{{f = Object.constructor("return 40+2")}}{{f()}}` outputs `42`. Never render a template written by an untrusted party.
- No template inheritance, includes, macros or custom filters. Functions placed in the tags serve as helpers.

## 2. Public API

The package entry `src/index.js` exports three functions.

### `convert(tags, template) → string`

| Parameter | Type | Meaning |
|---|---|---|
| `tags` | `Object` | Values visible to the template. Read and **written** by the template (see §3.3). |
| `template` | `string` | Template text. |

Returns the rendered string. Throws on syntax or runtime errors (§7).

### `convert_rules(rules, template) → {name, content}[]`

Renders the same template once per rule:

```js
convert_rules(
  [{ name: 'a', tags: { x: 1 } }, { name: 'b', tags: { x: 2 } }],
  '{{x}}'
); // → [{ name: 'a', content: '1' }, { name: 'b', content: '2' }]
```

The result keeps the order and the `name` of each rule. It is equivalent to `rules.map(r => ({ name: r.name, content: convert(r.tags, template) }))`, so the template is parsed again for every rule. Assignments write to the rule's own tags object (§3.3), so they are not seen by the next rule unless two rules share the same object.

### `parse_to_dom(template) → Goonode`

Parses a template into the node tree described in [Design §2](./design.md#2-node-tree-goonode) without rendering it. Useful for tooling and tests. The tree contains `parents` back-links, so it is cyclic and cannot be passed to `JSON.stringify` directly.

## 3. Processing model

### 3.1 Two phases

Rendering is two separate passes:

1. **Parse.** The whole template is scanned, every placeholder is classified and its expression parsed and validated, and the node tree is built. Any syntax error is thrown here, before anything is evaluated, so a template with a syntax error never changes the tags.
2. **Render.** The tree is walked depth first. Raw text is copied, expressions are evaluated and appended, `if` and `for` blocks choose or repeat their children.

### 3.2 Output conversion

The value of an expression placeholder is appended with string concatenation, which is `String(value)`:

| Value | Output |
|---|---|
| `undefined` (including unknown names) | `undefined` |
| `null` | `null` |
| Array `[1, 2]` | `1,2` |
| Plain object | `[object Object]` |
| Assignment expression | empty (an assignment outputs nothing) |

To output nothing for a missing value, write it explicitly, for example `{{x ?? ""}}`.

### 3.3 Tags are mutable state

The tags object passed in is the template's variable store, and it is not copied:

- An assignment `{{y = 2}}` writes `tags.y` on the caller's object, and the value stays there after `convert` returns.
- A `for` loop writes its loop variables into the tags while it runs and restores them afterwards (§6.2).

Callers who need their tags untouched should pass a copy.

### 3.4 Runtime errors

An error thrown while rendering (for example reading a property of `undefined`) aborts `convert`. No partial output is returned, but assignments that already ran remain in the tags.

## 4. Template syntax

### 4.1 Placeholders

A template is raw text with placeholders. A placeholder opens with `{{` and closes with `}}`. Its content, with surrounding whitespace trimmed, is one of:

| Content | Kind |
|---|---|
| empty, or only comments | comment, outputs nothing |
| `if expr` / `elseif expr` / `else` / `endif` | conditional directive (§6.1) |
| `for name in expr` / `for key, value in expr` / `endfor` | loop directive (§6.2) |
| anything else | expression (§5) |

Placeholders do not nest, and delimiters cannot be escaped. A `{{` or `}}` is always a delimiter, even inside a string literal: `{{"{{"}}` and `{{"}}"}}` are both errors. To output literal braces, build them from parts: `{{"{" + "{"}}`.

### 4.2 Classifying the content

1. Leading lines that are blank or contain only a `//` comment are dropped, so a directive may follow a comment line:
   ```
   {{// show the footer only for admins
   if user.admin}}
   ```
2. If the content starts with one of the keywords `if`, `elseif`, `else`, `endif`, `for`, `endfor` **as a whole word** (followed by whitespace or the end of the content), the placeholder is that directive. A name that only starts with a keyword, such as `format` or `iffy`, is an ordinary expression.
3. A keyword followed directly by another character is not a directive. `{{if(x)}}` is therefore parsed as the expression `if(x)` and fails with a JavaScript syntax error. Write `{{if (x)}}`.
4. Otherwise the content is parsed as an expression. If it contains no code at all (only whitespace or comments), it is a comment.

Comments use JavaScript syntax: `// to end of line` and `/* block */`, anywhere inside a placeholder.

### 4.3 Extended delimiters

An underscore attached to a delimiter removes whitespace or line breaks **outside** the placeholder. There are four forms:

| Form | Removes | Pattern consumed |
|---|---|---|
| `{{_` | spaces and tabs just before `{{` on the same line | `[ \t]*\{\{_` |
| `_{{` | the line break(s) and blank lines before `{{`, joining it to the end of the nearest non-blank line above; that line's trailing whitespace is kept | `((\r?\n)[ \t]*)+_\{\{` not followed by `_` |
| `_}}` | spaces and tabs just after `}}` on the same line | `_\}\}[ \t]*` |
| `}}_` | the line break(s) and blank lines after `}}`, joining it to the nearest non-blank line below; that line's leading whitespace is kept | `\}\}_([ \t]*(\r?\n))+` |

Rules for recognising them:

- Only `\n` and `\r\n` count as line breaks.
- `_{{` needs at least one line break before it, with only spaces or tabs between that line break and the `_`. Otherwise the `_` is ordinary text: `A  _{{x}}` outputs `A  _` followed by the value.
- `}}_` needs at least one line break after it, with only spaces or tabs between the `_` and that line break. Otherwise the `_` is ordinary text: `{{x}}_ A` outputs the value followed by `_ A`, and so does `{{x}}_` at the end of the template.
- `{{_` and `_}}` never remove line breaks.
- When the whitespace removed by a `}}_` and by the next `_{{` overlaps, it is removed once; the two do not interfere.
- Extended delimiters work the same on every kind of placeholder, including directives and comments. This is their main use: keeping `{{for}}` and `{{if}}` lines out of the output.

### 4.4 Ambiguity

Delimiters are found by regular expressions searching left to right, which settles the cases where an underscore could belong to the content or to a delimiter:

- `{{_x}}`, `{{x_}}`: the underscore is taken as part of the delimiter. Write `{{ _x }}` and `{{ x_ }}` when a name starts or ends with `_`.
- `_{{_x}}`: only `{{_` applies; the leading `_` is output as text.
- `{{x_}}_`: only `_}}` applies; the trailing `_` is output as text.
- `{{_}}` cannot be resolved and is rejected. Use `{{_ }}` or `{{ _}}`.

## 5. Expression language

### 5.1 Grammar

Expressions are parsed with acorn (`ecmaVersion: 2023`) as a single JavaScript expression statement, then checked against a whitelist. Anything not listed is a syntax error.

| Construct | Allowed form |
|---|---|
| Identifier | any name; resolved per §5.3 |
| Literal | string, number, boolean, `null`, regular expression, BigInt |
| Array | `[a, b, ...c]` |
| Object | `{a: 1, "b-c": 2, 3: x, d, [k]: v, ...o}`; values are expressions, no methods, getters or setters |
| Member access | `o.p`, `o[expr]` |
| Optional chaining | `o?.p`, `o?.[expr]`, `f?.()`, `o.m?.()`; an optional link that meets `null` or `undefined` makes the whole chain `undefined`, as in JavaScript |
| Call | `f(args)`, `o.m(args)`, `o[k](args)`; spread arguments allowed. The callee must be a name or a member access, so `f()()` is rejected |
| Unary | `+` `-` `~` `!` |
| Binary | `+` `-` `*` `/` `%` `==` `===` `!=` `!==` `<` `>` `<=` `>=` `in` |
| Logical | `&&` `\|\|` `??` |
| Conditional | `test ? a : b` |
| Assignment | `=` `+=` `-=` `*=` `**=` `/=` `%=` `&&=` `\|\|=` `??=`; the target must be a plain name |
| Sequence | `a, b, c` |

Not supported, among others: `**` as a binary operator (although `**=` is), bitwise binary operators, `typeof`, `void`, `delete`, `instanceof`, `new`, `++` / `--`, `this`, template literals, functions and arrow functions, assignment to a member (`o.a = 1`), and more than one statement.

### 5.2 Evaluation

Each construct follows JavaScript semantics, with these differences:

- **Assignment** writes `tags[name]` and evaluates to the empty string, so it outputs nothing.
- **Sequence** evaluates every item and joins their results as strings, starting from `""`. `{{a = 1, b = 2, a + b}}` outputs `3` (the assignments contribute empty strings), and `{{1, 2}}` outputs `12`. The result is always a string, which matters inside a condition (§6.1).
- **Calls** through a member keep `this`: `{{o.m()}}` calls `m` with `this === o`.
- **Short-circuit.** `&&`, `||` and `??` evaluate the right side only when the left side does not decide the result. `?:` evaluates only the branch it chooses. `&&=`, `||=` and `??=` evaluate the right side only when they assign. So `{{if item && item.name}}` is safe when `item` is `undefined`.

### 5.3 Name resolution

A name is looked up first among the own enumerable properties of the tags, then among the built-in globals below. A name found in neither is `undefined`; it is not an error.

There is no access to the JavaScript global scope. In particular `Math`, `JSON`, `String`, `Number`, `Date`, `NaN` and `Infinity` are all `undefined` unless the tags provide them.

Assigning to a name always writes the tags, so a tag can shadow a built-in global: after `{{range = 1}}`, `range` is `1` for the rest of the template.

### 5.4 Built-in globals

| Name | Meaning |
|---|---|
| `range(end)` | generator of `0, 1, …, end - 1` |
| `range(start, end, step?)` | generator from `start` towards `end`. `step` defaults to `1` when `start < end` and to `-1` otherwise. The range is half-open in both directions: `end` is never yielded. A `step` pointing away from `end` yields nothing; a `step` of `0` throws a `RangeError` |
| `range()` | empty generator |
| `stepper(init = 0, step = 1)` | counter object: `s.value` reads the current value, `s.next()` adds `step` and returns `""`, so it can be called inside a placeholder without output |
| `Object`, `Array`, `Map`, `Set` | the JavaScript built-ins, passed through |

`range` computes each item as `start + i * step`, so fractional steps do not accumulate error across items, but the values are still floating-point numbers; format them with `toFixed` when needed.

## 6. Directives

### 6.1 Conditionals

```
{{if cond1}} … {{elseif cond2}} … {{else}} … {{endif}}
```

- `elseif` may repeat; `elseif` and `else` are optional; `else` must be last.
- `if` and `elseif` need an expression. `else` and `endif` must have no expression, only optional comments.
- Conditions are tested in order using JavaScript truthiness, and only the first true branch is rendered. Conditions after it are not evaluated.
- `else if` is not a keyword: write `elseif`.
- A sequence in a condition yields a string, so `{{if a = 0, a}}` is true (the string `"0"` is non-empty).

### 6.2 Loops

```
{{for value in source}} … {{endfor}}
{{for key, value in source}} … {{endfor}}
```

The names before `in` must be plain identifiers. `source` is any expression.

| `source` | `for value in` iterates | `for key, value in` iterates |
|---|---|---|
| Array | elements | index (a number) and element |
| Other iterable (string, `Map`, `Set`, generator…) | its items | position (a **string**: `"0"`, `"1"`, …) and item |
| Other non-null object | own enumerable property values | property name and value |

- A falsy `source` (`undefined`, `null`, `0`, `""`, `false`) is a runtime error, `wrong for statement!`. An empty array or object is fine and renders nothing.
- A `Map` yields `[key, value]` pairs as its items, so `for k, v in map` gives `k = "0"` and `v = [key, value]`.
- Loop variables are written to the tags during each iteration. After the loop each one is restored to its previous value, or removed if it had none (or held `undefined`). Nested loops may reuse a name; the outer value comes back when the inner loop ends.
- Other assignments made inside the body are not undone: `{{for v in list}}{{last = v}}{{endfor}}{{last}}` outputs the last element.

### 6.3 Nesting

`if` and `for` blocks nest freely. Every block must be closed by its own end tag, in order: `{{for …}}{{if …}}{{endfor}}` is an error.

## 7. Errors

All errors are thrown as exceptions. Syntax errors are `SyntaxError`; acorn's own parse errors (also `SyntaxError`) pass through unchanged with acorn's message.

| Message | Cause |
|---|---|
| `expression syntax error` | not a single expression, or a construct outside §5.1 |
| `if expression syntax error!` / `elseif expression syntax error!` | `if` / `elseif` without a valid expression |
| `for expression syntax error!` | `for` without an expression |
| `for expression syntax error` | a loop head not of the form `name in expr` / `key, value in expr`, for example `{{for a < b}}` |
| `else syntax error!` / `endif syntax error!` / `endfor syntax error!` | an expression after `else`, `endif` or `endfor` |
| `wrong pair of IF!` | `elseif`, `else` or `endif` without a matching open `if`, or after `else` |
| `wrong pair of FOR!` | `endfor` without a matching open `for` |
| `if tag mismatch` / `for tag mismatch` / … | a block still open at the end of the template |
| `wrong pair of replacement标记不配对！` | unpaired `{{` / `}}`; the message also gives the position and the surrounding text |
| `wrong for statement!` (`Error`) | at render time: falsy loop source |
| `range() step must not be zero` (`RangeError`) | at render time: `range` called with a `step` of `0` |

Errors raised by the expression itself at render time, such as a `TypeError` from reading a property of `undefined`, propagate unchanged.
