---
id: kwjx21ws
opened: 2026-12-02T17:11:57.408Z
closed:
title: Define the security boundary of what expressions can do
status: open        # open | accepted | fixed | rejected | wontfix
labels: [security, design, breaking]
remote:
---

## Problem

### Background

gooplate originally did not allow method calls in templates. That made templates very complicated to write, so method calls were added later. Calls are now almost unrestricted, and a template can reach far more than rendering needs.

### Observed

- Any object leads to `Function` and arbitrary code: `{{f = Object.constructor("return 40+2")}}{{f()}}` outputs `42`. Removing the global `Object` does not help: `[].constructor.constructor` and `"".constructor.constructor` work just as well.
- The passed-through `Object` carries mutating static methods: `Object.assign(Object.prototype, …)` and `Object.defineProperty` can pollute prototypes, affecting the whole process and not only the current rendering.
- The built-in `call`, `apply` and `bind` of functions can change `this`, widening the reach further.
- Member access can read `constructor`, `__proto__` and `prototype`.
- Assignments write directly into the tags object passed in by the caller, and mutating methods such as `push` can change the data in the tags, so after rendering the caller sees data that the template has modified.

### Impact

The specification can currently only say "templates must be trusted". As soon as a template is written by someone other than the developer (for example, it comes from a configuration file or an end user), this is arbitrary code execution.

## Proposal

### Trust model

Templates may come from a configuration file or an end user, so gooplate must promise a boundary to its users.

What is promised:

- A template can reach only what the tags expose, plus a built-in allowlist.
- A template cannot obtain `Function` and cannot run arbitrary code.
- A template cannot modify prototypes or global objects, nor the data passed in by the caller.

What is not promised: resource usage. JavaScript in the same process cannot be fully isolated: infinite loops, huge loops and huge output can exhaust resources. The specification must say so: a caller that renders untrusted templates should run them in a worker with a timeout. The infinite loop caused by a `range` step in the wrong direction is handled by pa78f6dq.

The wording "templates must be trusted" in Spec §1 changes to the promise above and its limits.

### The boundary

A template may call only methods that belong to the data and have no side effects, and functions the caller explicitly hands to it:

1. Property reads: always forbid `constructor`, `prototype`, and names starting with `__` (such as `__proto__` and `__defineGetter__`). Handlebars has also forbidden access to prototype properties by default since 4.6.
2. Method calls are allowed from three sources only:
   - functions the caller puts in the tags, including own function properties of objects in the tags, authorised by and the responsibility of the caller. The specification must warn against putting objects with dangerous capabilities (such as file or database handles) into the tags.
   - the built-in `range` and `stepper`.
   - prototype methods on an allowlist: methods of `String` and `Number` (such as `toFixed`, `padStart`, `toUpperCase`), and non-mutating methods of `Array` (such as `join`, `map`, `slice`, `includes`). Mutating methods such as `push`, `sort` and `splice` are not allowed; the existing test `{{a.push(...b)}}` changes accordingly.
3. Narrow the passed-through globals to read-only static methods: `Object.keys`, `Object.values`, `Object.entries`, `Array.from`, `Array.isArray`. Stop passing through `Object`, `Array`, `Map` and `Set` as a whole.
4. Assignments no longer write into the caller's tags object but into a scope of their own for each rendering; a name is looked up in that scope first, then in the tags and the built-in globals. Spec §3.3 changes accordingly. This also isolates the rules of `convert_rules` from each other by construction.

Common forms such as `list.join(", ")`, `n.toFixed(2)` and `Object.entries(o)` keep working, so templates do not fall back to the complexity of the time when method calls were forbidden.

### Compatibility

This breaks existing uses that rely on passed-through globals such as `Object`, on mutating methods such as `push`, or on reading the results of template assignments from the tags after rendering, and should be released as a major version.

### Rejected alternatives

- Assuming templates are always written by the developer, with the goal of only reducing misuse: templates may come from a configuration file or an end user, so such a boundary is not enough.
- Removing only the global `Object`: `[].constructor.constructor` still reaches `Function`.
- Going back to forbidding method calls: templates would fall back to their original complexity.
- Only a blocklist of properties, with no restriction on methods: mutating APIs such as `Object.defineProperty` remain usable, and a blocklist is hard to make exhaustive.

## Decision
