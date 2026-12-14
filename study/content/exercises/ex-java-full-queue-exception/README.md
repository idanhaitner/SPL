---
title: Pass the problem up
chapter: waiting-and-liveness
order: 3
lang: java
---

- In a program with **one thread**, a full queue stays full forever, so waiting is pointless.
- Instead, `add` **passes the problem up**: it throws a **checked exception**.
- `addAll` is the caller. It **catches** the exception and stops.
- **Task:** finish `add` and `addAll`.

**Requirements**

- `void add(T obj) throws FullQueueException`: if `lst.size() == capacity`, throw `new FullQueueException()` and add nothing. Otherwise add `obj` at the end of `lst`.
- `int addAll(java.util.List<T> items)`: call `add` for each item, in order. When `add` throws, **catch** the exception and stop. Return how many items were added.
- `addAll` declares no `throws`: the exception must not leave it.

**Background**

```java
class FullQueueException extends Exception {
    private static final long serialVersionUID = 1L;
    FullQueueException() { super("full queue"); }
}

class SerialQueue<T> {
    private final java.util.List<T> lst = new java.util.ArrayList<>();
    private final int capacity;

    SerialQueue(int capacity) { this.capacity = capacity; }

    void add(T obj) throws FullQueueException { /* you */ }
    int addAll(java.util.List<T> items) { /* you */ }
    int size() { return lst.size(); }
}
```

- `FullQueueException` extends `Exception` and not `RuntimeException`, so it is **checked**. Every method it can leave must declare it with `throws`, or catch it with `try-catch`.
- A thrown exception climbs the call stack until a matching `catch`. The rest of the `try` is skipped.

:::example
**Input:** a queue of capacity 2. `addAll(List.of("a", "b", "c"))`

**Result:** returns 2. `"a"` and `"b"` are in the queue, and `"c"` is not
:::

:::hint
`add`: `if (lst.size() == capacity) throw new FullQueueException();` then `lst.add(obj);`.
:::

:::hint
`addAll`: keep a counter. Put the loop inside `try { ... } catch (FullQueueException e) { }`, add one to the counter after each `add`, and return the counter after the `try`.
:::

:::case name="add on a full queue throws"
Check the size **before** adding. A full queue must stay at `capacity` items.
:::

:::case name="addAll stops at the first failure"
Count an item only after its `add` returned normally. Return the count after the `catch`.
:::
