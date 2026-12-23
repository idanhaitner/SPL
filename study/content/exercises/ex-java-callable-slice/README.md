---
title: A task that returns a result
chapter: concurrency
order: 2
lang: java
---

A long array is summed in pieces, one task for each piece. Each task **returns** its sum, so it is a `Callable` and not a `Runnable`. Finish the class `SliceSum`.

**Requirements**

- `SliceSum` must implement `Callable<Long>`.
- `SliceSum(int[] data, int from, int to)`: remember the array and the two borders.
- `call()`: return the sum of `data[from]` up to `data[to - 1]`. The cell `data[to]` is not included.
- If `from` is negative or `to` is larger than the array, `call()` throws an `IllegalStateException`.

**Background**

- `Callable<V>` has one method, `V call() throws Exception`. An executor runs it with `submit`, and gives back a `Future<V>`, whose `get()` returns the value.
- `call()` is an ordinary method. The test calls it directly, on this thread, because the online Java runner cannot start threads.
- An exception thrown in `call()` is not lost. With an executor, it reaches whoever calls `get()`.

:::example
**Input:** `new SliceSum(new int[]{5, 1, 2, 9}, 1, 3).call()`

**Result:** 3, which is 1 + 2
:::

:::hint
Write `class SliceSum implements Callable<Long>`, with a method `public Long call()`.
:::

:::hint
Check the borders first. Then use a `long` that starts at 0, and a loop from `from` while the index is smaller than `to`.
:::

:::case name="is a Callable"
`SliceSum` must say `implements Callable<Long>`, so that it can be given to `submit`.
:::

:::case name="the sum does not overflow"
Add into a `long`. Two large `int` values do not fit in an `int`.
:::

:::case name="bad borders throw"
A task reports a problem by throwing. Throw `IllegalStateException` before the loop starts.
:::
