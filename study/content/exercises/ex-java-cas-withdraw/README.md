---
title: Withdraw without a lock
chapter: synchronization
order: 3
lang: java
---

A bank balance is shared by many threads, and it may never go below zero. Finish `withdraw` with a compare-and-set loop, and no `synchronized`.

**Requirements**

- `boolean withdraw(Cell balance, int amount)`: if the balance is at least `amount`, lower it by `amount` and return `true`. Otherwise change nothing and return `false`.
- If another thread changed the balance in the middle, try again with the new value.
- The balance must never become negative, not even for a moment.

**Background**

- `Cell` holds one number, like Java's `AtomicInteger`. `compareAndSet(expected, next)` writes `next` and returns `true` only if the value is still `expected`. Otherwise it changes nothing and returns `false`.
- The online Java runner cannot start threads. So the test uses a `Cell` that plays the other thread: it changes the value between your `get` and your `compareAndSet`.

:::example
**Input:** the balance is 100. `withdraw(balance, 80)` reads 100, and then another thread takes 80.

**Result:** `withdraw` returns `false`, and the balance stays 20
:::

:::hint
Each round does three things: read the value into a local variable, decide, and call `compareAndSet` with that same local variable.
:::

:::hint
Where is the check `old < amount`? If it stands before the loop, it looks at a value that may already be outdated. Put it inside the loop.
:::

:::case name="another thread took the money"
The value changed after your first check. Check again in every round, before `compareAndSet`.
:::

:::case name="retries after a small change"
`compareAndSet` returned `false`, but there is still enough money. Go around the loop again instead of giving up.
:::
