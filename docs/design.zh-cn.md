# gooplate 设计

[English](./design.md) · [规格](./spec.zh-cn.md)

本文档说明 gooplate 的实现方式：模块划分、数据结构和算法，以及主要设计决策背后的理由。gooplate 做什么，即模板语法、表达式语言和错误行为，由[规格文档](./spec.zh-cn.md)规定。文中“规格 §4.2”这类引用指向该文档。

## 目录

1. [模块](#1-模块)
2. [节点树（Goonode）](#2-节点树goonode)
3. [解析器](#3-解析器)
4. [渲染器](#4-渲染器)
5. [设计决策](#5-设计决策)
6. [构建与发布](#6-构建与发布)

## 1. 模块

| 文件 | 职责 |
|---|---|
| `src/gooparse.js` | 扫描器和解析器：查找替换符、分类、校验表达式、建立节点树。导出 `parse_to_dom`。 |
| `src/converter.js` | 渲染器：基于 acorn AST 的树遍历解释器。导出 `convert` 和 `convert_rules`，并定义内置全局量。 |
| `src/index.js` | 重新导出公开 API。 |

## 2. 节点树（Goonode）

每个节点都有 `type`，通常还有 `text`（去掉首尾空白的替换符内容）。容器节点有 `contents`，以及指向其容器的 `parents` 链接。

| `type` | 字段 | 说明 |
|---|---|---|
| `root` | `text: ""`、`contents` | `parse_to_dom` 返回的树 |
| `raw` | `text`、`contents: []`、`range` | 替换符之间的原始文本，可以为空 |
| `expression` | `text`、`expression`、`contents: []`、`range` | `expression` 是 acorn 的 AST 节点 |
| `ifs` | `text`、`contents`、`range`、`parents` | 把一个 `if`、若干 `elseif` 和可选的 `else` 作为同级节点包在一起 |
| `if` | `expression`、`contents`、`parents` | 第一个分支；它没有自己的 `range` 和 `text`，由 `ifs` 节点持有 |
| `elseif` / `else` | `text`、`expression`（仅 elseif）、`contents`、`range`、`parents` | |
| `for` | `text`、`expression`、`contents`、`range`、`parents` | `expression` 是 `in` 表达式；`key, value` 形式下其 `left` 被改写为两个标识符组成的数组 |

注释、`endif` 和 `endfor` 替换符不产生节点。

`range` 为 `[range_left, content_left, content_right, range_right]`，都是模板中的偏移量：

- `range_left` … `range_right` 是整个替换符，包括扩展分隔符吃掉的空白；
- `content_left` … `content_right` 是分隔符之间的内容。

对于 `raw` 节点，外侧两个值与内侧两个值相等。

## 3. 解析器

扫描器在模板上运行两个全局正则表达式：

```js
const reg_left  = /((\r?\n)[ \t]*)+_\{\{(?!_)|[ \t]*\{\{_|\{\{/g;
const reg_right = /_\}\}[ \t]*|\}\}_([ \t]*(\r?\n))+|\}\}/g;
```

对每个开始匹配，它先输出自上一个替换符以来的原始文本，再查找下一个结束匹配，然后把内容交给分类器。`}}_` 与下一个 `_{{` 之间重叠的空白会被裁掉。分隔符顺序错乱或缺失时，抛出带出错位置的配对错误。

分类器（[规格 §4.2](./spec.zh-cn.md#42-内容分类)）把内容转成节点，用 `acorn.parse` 解析表达式，再用白名单函数 `is_limited_expression` 校验。校验是递归的，且完全在解析阶段完成，因此渲染器可以假定 AST 格式良好。

块结构用一个游标（`current_node`）来建立，它起着栈的作用：

- `if` 压入一个 `ifs` 节点，并进入其第一个 `if` 分支；
- `elseif` / `else` 先从当前分支弹出，再压入一个同级分支；
- `endif` 弹出两次（先出分支，再出 `ifs`）；
- `for` 压入，`endfor` 弹出；
- `raw` 和 `expression` 节点追加到当前容器。

结束时游标必须回到根节点。

解析器把文档和游标放在模块级变量中。由于解析是同步的且不会重入，这样做是安全的。

## 4. 渲染器

`convert_dom` 遍历容器的 `contents`，拼接每个子节点的输出。`compute_es_expression` 递归地对 acorn 节点求值，每种节点类型一个分支。它从不调用 `eval` 或 `Function`；模板只能通过传给它的函数执行任意代码（[规格 §1](./spec.zh-cn.md#1-范围)）。

名称查找在每次访问标识符时构造 `{...globals, ...tags}`。这让查找规则保持简单，代价是每读一次名称就复制一次 tags；对 gooplate 面向的模板规模而言，这点开销可以忽略。

## 5. 设计决策

- **用 acorn 加白名单，而不是手写表达式解析器。** 复用真正的 JavaScript 解析器，可以白得完全一致的 JavaScript 语法和精确的错误位置。白名单让求值器保持小巧，并把每个不支持的结构都变成解析阶段的明确语法错误。
- **用解释器，而不是 `new Function`。** 直接对 AST 求值，使名称解析由 gooplate 掌控（只有 tags 和内置全局量可见），也能在禁止动态代码的环境中运行。它不是安全边界（[规格 §1](./spec.zh-cn.md#1-范围)）。
- **先全部解析，再开始渲染。** 无论一组 tags 会走哪些分支，语法错误都会暴露出来；解析失败时 tags 也保持不变。
- **不缓存模板。** `convert` 每次调用都会解析，`convert_rules` 中每条规则也各解析一次。预期模板都比较小；需要多次渲染同一模板的调用方可以缓存 `parse_to_dom` 的结果，但目前还没有渲染预解析树的公开 API。
- **把空白控制放在分隔符里。** 把裁剪写成 `{{` / `}}` 的一部分，使它在发生的位置一目了然，也不需要另外的配置。

## 6. 构建与发布

- 源码是 `src/` 下的 ES 模块。唯一的运行时依赖是 `acorn`。
- `pnpm build` 用 rolldown 打包出 `lib/index.js`（ESM）和 `lib/index.cjs`（CommonJS），用 `tsc` 从 JSDoc 生成 `lib/index.d.ts`，并为 Deno 写出 `lib/mod.ts`。
- 以 `gooplate` 发布到 npm，以 `@fdcn/gooplate` 发布到 JSR。
- 测试使用 `node:test`：`test/test.js` 覆盖渲染，`test/gooparse.test.js` 覆盖节点树。用 `pnpm test` 运行。

