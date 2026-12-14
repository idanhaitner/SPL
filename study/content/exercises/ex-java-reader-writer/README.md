---
title: A reader-writer lock
chapter: liveness
order: 2
lang: java
---

- Any number of threads may **read** at once.
- A thread that **writes** needs the object to itself: no other writer, and no reader.
- **Task:** finish the four lock methods and the two **policy** methods, with the first policy: readers first.

**Requirements**

- `boolean allowRead()`: true when no writer is inside.
- `boolean allowWrite()`: true when no writer and no reader is inside.
- `synchronized void readLock()`: while `allowRead()` is false, wait. Then count one more active reader.
- `synchronized void readUnlock()`: count one fewer active reader, and wake all waiting threads.
- `writeLock` and `writeUnlock` do the same for `activeWriters`, with `allowWrite()`.

**Background**

- All four lock methods are the waiting pattern. The policy, who may enter when, lives only in `allowRead` and `allowWrite`.
- Use `notifyAll` here, not `notify`: readers and writers wait for **different** conditions, so waking one random thread may wake the wrong one.
- This policy can **starve writers**: if readers keep arriving, `activeReaders` never drops to 0.
- The online Java runner cannot start threads, so the test calls the methods one after the other, in an order that never needs to wait.

```java
class ReaderWriter {
    private int activeReaders = 0;   // threads reading now
    private int activeWriters = 0;   // threads writing now: 0 or 1

    synchronized void readLock() throws InterruptedException { }
    synchronized void readUnlock() { }
    synchronized void writeLock() throws InterruptedException { }
    synchronized void writeUnlock() { }

    synchronized boolean allowRead() { return false; }
    synchronized boolean allowWrite() { return false; }
}
```

:::example
**Input:** `readLock()`, `readLock()`

**Result:** two readers are inside, `allowRead()` is `true`, and `allowWrite()` is `false`
:::

:::hint
`readLock` is `while (!allowRead()) wait();` then `activeReaders++;`. `readUnlock` is `activeReaders--;` then `notifyAll();`.
:::

:::case name="readers share, writers wait"
While a reader is inside, `allowWrite()` must be `false`, but `allowRead()` must stay `true`.
:::

:::case name="a writer is alone"
While a writer is inside, both `allowRead()` and `allowWrite()` must be `false`.
:::
