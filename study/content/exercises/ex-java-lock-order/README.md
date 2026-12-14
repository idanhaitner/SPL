---
title: A transfer that cannot deadlock
chapter: liveness
order: 3
lang: java
---

- `transfer` moves money between two accounts, so it needs **both** locks.
- If T1 calls `transfer(a, b)` while T2 calls `transfer(b, a)`, each may hold one lock and wait for the other: a **deadlock**.
- The fix is **resource ordering**: every thread takes the locks in the same global order.
- **Task:** finish `lockOrder` and `transfer`.

**Requirements**

- `static Account[] lockOrder(Account x, Account y)`: return the two accounts as an array of length 2, the one with the **lower `id` first**.
- `static void transfer(Account from, Account to, int amount)`: get the order from `lockOrder`, lock the first account, then inside it lock the second, and move `amount` from `from` to `to`.
- `transfer(a, b, ...)` and `transfer(b, a, ...)` must lock the same account first.

**Background**

- A deadlock needs a **cycle**: T1 holds A and wants B, while T2 holds B and wants A. If everyone must take the lower id first, nobody can hold B while asking for A, so no cycle can form.
- The thread that arrives second waits **while holding nothing**.
- The online Java runner cannot start threads, so the test checks the order and the money, one call at a time.

```java
class Account {
    final int id;
    int balance;
    Account(int id, int balance) { this.id = id; this.balance = balance; }
}

class Bank {
    static Account[] lockOrder(Account x, Account y) { return null; }
    static void transfer(Account from, Account to, int amount) { }
}
```

:::example
**Input:** `a` has id 1, `b` has id 2. `lockOrder(b, a)`

**Result:** `[a, b]`, the same as `lockOrder(a, b)`
:::

:::hint
`lockOrder` is one comparison: `x.id < y.id ? new Account[] { x, y } : new Account[] { y, x }`.
:::

:::hint
In `transfer`, write `Account[] order = lockOrder(from, to);`, then `synchronized (order[0]) { synchronized (order[1]) { ... } }`. Inside, change the balances of `from` and `to`, not of `order[0]` and `order[1]`.
:::

:::case name="both directions use one order"
`lockOrder(a, b)` and `lockOrder(b, a)` must return the same array. That single order is what makes a cycle impossible.
:::

:::case name="transfer back moves money"
The order of locking must not change the direction of the money: `transfer(b, a, ...)` still takes from `b` and gives to `a`.
:::
