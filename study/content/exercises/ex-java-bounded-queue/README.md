---
title: A bounded queue that waits
chapter: waiting-and-liveness
order: 2
lang: java
---

- A **bounded queue** holds at most `capacity` items, in first-in first-out order.
- `add` is a **guarded method**: it waits while the queue is full.
- `remove` waits while the queue is empty.
- **Task:** finish `add` and `remove` with the **waiting pattern**.

**Requirements**

- `synchronized void add(T obj)`: while `lst.size() == capacity`, wait. Then add `obj` at the end of `lst` and wake the waiting threads.
- `synchronized T remove()`: while `lst.size() == 0`, wait. Then remove the **first** item, wake the waiting threads, and return it.
- Wait inside a `while`, never an `if`. Call `notifyAll()`, not `notify()`, after every change.

**Background**

```java
class BoundedQueue<T> {
    private final java.util.List<T> lst = new java.util.ArrayList<>();
    private final int capacity;

    BoundedQueue(int capacity) { this.capacity = capacity; }

    synchronized void add(T obj) throws InterruptedException { /* you */ }
    synchronized T remove() throws InterruptedException { /* you */ }
    synchronized int size() { return lst.size(); }
}
```

- The pattern: take the lock, `while (!precondition) wait();`, act, `notifyAll()`.
- `add` needs room (`lst.size() < capacity`). `remove` needs an item (`lst.size() > 0`).
- `wait()` **releases the lock** while it waits, so another thread can get in and change the queue.
- The online runner cannot start threads, so the tests call the methods in an order that never has to wait.

:::example
**Input:** a queue of capacity 2. `add("a")`, `add("b")`, then `remove()`

**Result:** `remove()` returns `"a"`, and `size()` is 1
:::

:::hint
`add`: `while (lst.size() == capacity) wait();` then `lst.add(obj);` then `notifyAll();`.
:::

:::hint
`remove` is the mirror image. `lst.remove(0)` removes and returns the first item: keep it in a local variable, call `notifyAll()`, then return it.
:::

:::case name="items come out in order"
A queue is first-in first-out. Remove from index 0, not from the end.
:::

:::case name="fill to capacity, then make room"
After a `remove` on a full queue there is room again, so the next `add` must not wait.
:::

:::case name="add and remove use the lock"
`wait` and `notifyAll` are legal only while holding the lock. Keep both methods `synchronized`.
:::
