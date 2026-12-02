# Changelog

## v1.1.4 - 2026-12-03

### Fixed

- `&&`, `||`, `??`, `?:` and `&&=`, `||=`, `??=` now short-circuit as in JavaScript. Previously both sides were always evaluated, so guards such as `{{if item && item.name}}` threw when `item` was undefined, and side effects on the skipped side still ran.
- Optional chaining now follows JavaScript: an optional link that meets `null` or `undefined` makes the whole chain `undefined`. Previously `{{a?.b.c}}` and `{{a?.b?.c}}` threw when `a` was undefined, and optional calls `{{f?.()}}` / `{{o.m?.()}}` crashed with an internal error.
- String and numeric keys of object literals, as in `{"a": 1}` or `{1: "x"}`, are kept. Previously they were stored under the key `"undefined"`.
- A malformed `for` loop head is now a syntax error at parse time. Previously `{{for a < b}}` ran like `{{for a in b}}`, and other malformed heads failed only when rendered.
- `range()` is half-open in both directions, as the README states. Descending ranges no longer include `end`: `range(3, 0)` yields `3, 2, 1` (was `3, 2, 1, 0`) and `range(5, 5)` is empty (was `5`). Templates that relied on the old output will render differently. A step pointing away from `end` yields nothing instead of looping forever, a step of `0` throws a `RangeError`, and fractional steps no longer accumulate error.

### Documentation

- Added a specification and a design document, each in English and Chinese, under `docs/`.
- The README now warns that templates are not sandboxed yet: an expression can run arbitrary code, so only trusted templates should be rendered.

## v1.1.4 - 2026-12-03 (中文)

### 修复

- `&&`、`||`、`??`、`?:` 以及 `&&=`、`||=`、`??=` 现在与 JavaScript 一样短路求值。此前两侧总会求值，因此 `item` 为 undefined 时 `{{if item && item.name}}` 这类判空写法会报错，被跳过一侧的副作用也照常发生。
- 可选链现在遵循 JavaScript 语义：可选的一环遇到 `null` 或 `undefined` 时，整条链为 `undefined`。此前 `a` 为 undefined 时 `{{a?.b.c}}` 和 `{{a?.b?.c}}` 会报错，可选调用 `{{f?.()}}` / `{{o.m?.()}}` 会以内部错误崩溃。
- 对象字面量的字符串键和数字键（如 `{"a": 1}`、`{1: "x"}`）现在得以保留。此前它们被存为键 `"undefined"`。
- 格式不对的 `for` 循环头现在在解析阶段报语法错误。此前 `{{for a < b}}` 的行为与 `{{for a in b}}` 相同，其他错误的循环头要到渲染时才失败。
- `range()` 在两个方向上都是半开区间，与 README 的说明一致。递减区间不再包含 `end`：`range(3, 0)` 产生 `3, 2, 1`（原为 `3, 2, 1, 0`），`range(5, 5)` 为空（原为 `5`）。依赖旧输出的模板渲染结果会改变。步长背离 `end` 时不产生任何值，而不再无限循环；步长为 `0` 时抛出 `RangeError`；小数步长不再累积误差。

### 文档

- 在 `docs/` 下新增规格文档和设计文档，各有中英文版本。
- README 现在提示模板尚无沙箱：表达式可以执行任意代码，只应渲染可信的模板。

## v1.1.3 - 2026-11-30

Supersedes 1.1.2, which was published to npm by mistake with local files and has been deprecated. 1.1.2 had the same code changes as this release.

### Fixed

- Variables whose names start with a directive keyword (such as `format`, `iffy`, `elsewhere`, `forecast`) are now output as ordinary expressions. Previously `{{format}}` was read as a `{{for}}` directive and threw a syntax error. `if`, `elseif`, `else`, `endif`, `for` and `endfor` are now recognized only as whole words.
- Errors for unpaired `{{` / `}}` now report the real position and the offending text, instead of `位置: NaN` with empty content.
- `parse_to_dom` now gives the trailing raw text node a `range`, like every other node.

### Tests

- Added unit tests for `parse_to_dom` (node structure, `if` / `for` nesting, extended delimiter ranges, exact error messages) and for `convert_rules`.

## v1.1.3 - 2026-11-30 (中文)

取代 1.1.2：该版本误将本地文件发布到了 npm，已声明作废，其代码改动与本版本相同。

### 修复

- 名称以指令关键字开头的变量（如 `format`、`iffy`、`elsewhere`、`forecast`）现在按普通表达式输出。此前 `{{format}}` 会被当作 `{{for}}` 指令解析并抛出语法错误。现在 `if`、`elseif`、`else`、`endif`、`for`、`endfor` 只在作为完整单词时才识别为指令。
- `{{` / `}}` 不配对时，错误信息现在给出真实的位置和出错的文本，不再显示 `位置: NaN` 和空内容。
- `parse_to_dom` 生成的末尾原始文本节点现在也带有 `range`，与其他节点一致。

### 测试

- 新增 `parse_to_dom` 的单元测试（节点结构、`if` / `for` 嵌套、扩展分隔符的范围、精确的错误信息）以及 `convert_rules` 的测试。

## v1.1.1 - 2026-06-25

### Changed

- `_{{` and `}}_` now merge with the nearest non-blank line: they strip the line breaks and blank lines in between, but keep the whitespace on that non-blank line (its trailing whitespace for `_{{`, its leading whitespace for `}}_`).
- When there is no line break to remove — no newline on that side, or non-whitespace text between the newline and the delimiter — the `_` of `_{{` / `}}_` is output as a literal character instead of being treated as a trim marker.

## v1.1.1 - 2026-06-25 (中文)

### 变更

- `_{{` 和 `}}_` 现在与最近的非空行合并：移除中间的换行和空行，但保留该非空行上的空白（`_{{` 保留其行尾空白，`}}_` 保留其行首空白）。
- 没有可移除的换行时（这一侧没有换行，或换行与替换符之间有非空白字符），`_{{` / `}}_` 中的 `_` 按普通字符输出，不再视为空白移除标记。

## v1.1.0 - 2026-06-24

### Breaking changes

- `{{_` and `_}}` now strip only spaces and tabs on their side, and no longer strip line breaks.

### Added

- `_{{` strips the whitespace before the tag including line breaks and blank lines, the counterpart of `}}_`.
- `_{{_` outputs a literal `_` before the tag, like `_}}_` does after it.

### Changed

- `}}_` removes the line break after the tag and any following blank lines, and stops at the first line with content.

### Fixed

- The JSR install command in the README is now `deno add jsr:@fdcn/gooplate`.

## v1.1.0 - 2026-06-24 (中文)

### 破坏性变更

- `{{_` 和 `_}}` 现在只移除所在一侧的空格和制表符，不再移除换行。

### 新增

- `_{{` 移除替换符前的空白，包括换行和空行，与 `}}_` 相对应。
- `_{{_` 在替换符前输出一个普通的 `_`，与替换符后的 `_}}_` 对应。

### 变更

- `}}_` 移除替换符后的换行以及随后的空行，遇到第一个有内容的行即停止。

### 修复

- README 中的 JSR 安装命令改为 `deno add jsr:@fdcn/gooplate`。

## v1.0.0 - 2026-06-20

First release under the name `gooplate`. Changes since `gooconverter` v0.4.5.

### Breaking changes

- The package is renamed from `gooconverter` to `gooplate` (npm) and published to JSR as `@fdcn/gooplate`.
- Template syntax is now JS-like: directives lose the `#` prefix (`{{#if}}` → `{{if}}`, likewise `elseif`, `else`, `endif`, `for`, `endfor`), and comments are written as `{{// text}}` instead of `{{# text}}`. A `//` comment may also follow any expression or directive.
- Exported APIs are renamed to snake_case: `convertRules` → `convert_rules`, `parseToDOM` → `parse_to_dom`. `convert` is unchanged.
- `range(start, end, step)` returns a generator instead of an array, and can count down.
- Variables assigned inside `{{for}}` and `{{if}}` blocks are no longer confined to a sub-scope; they remain visible after the block.

### Added

- `stepper(start, step)`: a counter whose `next()` advances to the next value (and outputs nothing) and whose `value` holds the current one.
- Logical assignment operators `&&=` and `||=`.
- Extended delimiters for whitespace control: `{{_` strips whitespace before the tag, `_}}` strips whitespace after it, and `}}_` removes the line break after the tag along with following blank lines. `_}}_` outputs a literal `_` after the tag.
- TypeScript declarations (`lib/index.d.ts`) and a Deno / JSR entry point.
- English README; the Chinese README is now `README.zh-cn.md`.

### Changed

- Errors for unpaired `{{` / `}}` now quote the surrounding text and the position of the problem.

## v1.0.0 - 2026-06-20 (中文)

以 `gooplate` 为名的首个版本。相对于 `gooconverter` v0.4.5 的变更。

### 破坏性变更

- 包名从 `gooconverter` 改为 `gooplate`（npm），并以 `@fdcn/gooplate` 发布到 JSR。
- 模板语法改为类 JS 风格：指令去掉 `#` 前缀（`{{#if}}` → `{{if}}`，`elseif`、`else`、`endif`、`for`、`endfor` 同理），注释写作 `{{// 文本}}`，不再使用 `{{# 文本}}`。任何表达式或指令后面都可以跟 `//` 注释。
- 导出的 API 改为 snake_case 命名：`convertRules` → `convert_rules`，`parseToDOM` → `parse_to_dom`。`convert` 不变。
- `range(start, end, step)` 返回生成器而不是数组，并支持递减。
- 在 `{{for}}` 和 `{{if}}` 块内赋值的变量不再局限于子作用域，块结束后仍然可用。

### 新增

- `stepper(start, step)`：步进器，`next()` 步进到下一个值（本身不产生输出），`value` 为当前值。
- 逻辑赋值运算符 `&&=` 和 `||=`。
- 用于控制空白的扩展替换符：`{{_` 移除替换符前的空白，`_}}` 移除替换符后的空白，`}}_` 移除替换符后的换行以及随后的空行。`_}}_` 会在替换符后输出一个普通的 `_`。
- TypeScript 类型声明（`lib/index.d.ts`）以及 Deno / JSR 入口。
- 英文 README；中文 README 改名为 `README.zh-cn.md`。

### 变更

- `{{` / `}}` 不配对时，错误信息会给出出错位置和附近的文本。
