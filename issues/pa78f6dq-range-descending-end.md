---
id: pa78f6dq
opened: 2026-12-02T17:11:57.399Z
closed: 2026-12-02T17:43:45.691Z
title: Descending range includes end, and a step in the wrong direction never ends
status: fixed        # open | accepted | fixed | rejected | wontfix
labels: [bug, builtins]
remote:
---

## Problem

The built-in `range(start, end, step)` uses `direct === (index < end)` as its loop condition. When ascending, `end` is excluded. When descending, `index < end` is `false` once `index` equals `end`, which equals `direct` (`false`), so `end` is included.

Observed:

- `range(3)` yields `0, 1, 2`.
- `range(3, 0)` yields `3, 2, 1, 0`.
- `range(5, 5)` yields `5` instead of an empty sequence.

The README states that `end` is excluded. The existing test `range(10, 8, -0.2)` expects output that includes `8.0`, which writes the current behaviour into the tests.

In addition, when the direction of `step` is opposite to the direction from `start` to `end` (such as `range(0, 10, -1)`), the generator never ends; the same happens when `step` is `0`.

## Proposal

Make every range half-open, excluding `end`, consistent with the ascending case, the README and the `range` of Python: the loop condition becomes `index < end` when ascending and `index > end` when descending, and `range(5, 5)` is empty. Update the expected values of the existing test accordingly.

For an abnormal step, follow Python: a step in the opposite direction yields an empty sequence, and a `step` of `0` throws an error.

Fractional steps accumulate floating-point error, which makes it uncertain whether values near the end point are included; consider computing each item as `start + i * step`.

Rejected alternative: keeping `end` included and changing the README. The rules for ascending and descending ranges would then differ, which is hard to remember.

## Decision

The proposal is accepted: every range is half-open, excluding `end`; a step in the opposite direction yields an empty sequence; a `step` of `0` throws an error; each item is computed as `start + i * step`. The reason is that ascending and descending ranges follow one rule, consistent with the README and the `range` of Python.
