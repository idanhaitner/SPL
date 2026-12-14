---
title: A semaphore built on wait and notify
chapter: liveness
order: 1
lang: java
---

- A **semaphore** holds a number of **permits**, like free places in a parking lot.
- A thread takes a permit to enter, and gives it back when it leaves.
- **Task:** finish `acquire`, `release`, and `tryAcquire`.

**Requirements**

- `synchronized void acquire()`: while no permit is free, wait. Then take one permit.
- `synchronized void release()`: give one permit back, but never let `free` grow past `permits`. Then wake one waiting thread.
- `synchronized boolean tryAcquire()`: never wait. If a permit is free, take it and return `true`. Otherwise return `false` at once.
- Wait inside a `while` loop, never inside an `if`.

**Background**

- The semaphore starts with `free == permits`.
- A thread that leaves `acquire` keeps a **permit**, not the lock. The lock of the semaphore is free again, so several threads can be "inside" at once.
- `notify` is enough here: every waiter waits for the same thing, a free permit, and one `release` frees exactly one.
- The online Java runner cannot start threads, so the test calls the methods one after the other, in an order that never needs to wait.

```java
class Semaphore {
    private final int permits;   // how many may be inside together
    private int free;            // how many permits are left right now

    Semaphore(int permits) { this.permits = permits; this.free = permits; }

    synchronized void acquire() throws InterruptedException { }
    synchronized void release() { }
    synchronized boolean tryAcquire() { return false; }
    synchronized int available() { return free; }
}
```

:::example
**Input:** `new Semaphore(2)`, then `tryAcquire()` three times

**Result:** `true`, `true`, `false`, and `available()` is `0`
:::

:::hint
`acquire` is the waiting pattern with the condition `free > 0`: `while (free == 0) wait();` then `free--;`.
:::

:::hint
`release` is `if (free < permits) free++;` then `notify();`. `tryAcquire` is `acquire` with the `while` replaced by an early `return false`.
:::

:::case name="tryAcquire stops at zero"
With no free permit, `tryAcquire` must return `false` and leave `free` at 0. It must never go negative.
:::

:::case name="release never exceeds permits"
An extra `release` must not create a permit that never existed. Guard the increase with `if (free < permits)`.
:::
