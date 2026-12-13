---
id: bridge-locks-and-waiting
title: "Review: locks and waiting"
kind: bridge
reviews: [synchronization, waiting-and-liveness]
blurb: "A look back at synchronization and waiting: which lock makes a contract hold, how a thread waits for a precondition, and how threads get stuck."
sources:
  - "materials/notes/lecture-notes.docx.pdf"
---

The last two chapters gave you the tools for the problems you met earlier: locks that turn several steps into one, and a way for a thread to wait until an object is ready for it. This review uses them in a museum, at the ticket counter, at the coat check, and with the guided-tour groups. It closes the concurrency part of the course.

## One lock, one step

- **`synchronized (o) { ... }` is a critical section.** Only the thread that holds the lock of `o` runs inside it. Any other thread that wants the same lock is blocked until it is released. See [Synchronization](topic:synchronization).
- **A `synchronized` method locks `this`** for the whole method.
- **Protocol A, full synchronization:** every access to a field, reads included, happens while holding the object's lock.
- **Protocol B:** groups of methods that touch different fields can each have a lock of their own. **Protocol C:** an operation that touches several objects uses one lock that stands for all of them.
- **A lock protects one critical section, not a sequence of them.** Two calls to synchronized methods are two critical sections, and another thread can run between them.
- **An immutable object needs no lock.** Its fields are `private final`, its class is `final`, and a command returns a new object.

:::problem id=br5-two-safe-calls title="Two safe calls at the ticket counter" source="materials/notes/lecture-notes.docx.pdf" kind=exercise solution_origin=derived
- A museum sells tickets for one exhibition. All the cashier threads share one `TicketCounter` object.
- Every method of `TicketCounter` is `synchronized`, so each one locks the counter for the length of that method.
- 4 tickets are left. Cashier threads A and B each serve a family of 3, and each runs the `if` at the bottom.

```java
class TicketCounter {
    private int left;

    TicketCounter(int tickets) { left = tickets; }

    // invariant: left() >= 0
    public synchronized int left() { return left; }
    public synchronized boolean canSell(int n) { return n <= left; }

    // call only when n >= 0 && canSell(n)
    public synchronized void sell(int n) { left = left - n; }
}

// each cashier thread, on the shared counter:
if (counter.canSell(3)) {
    counter.sell(3);
}
```

:::check id=br5-two-safe-calls-q1
Follow cashiers A and B.

While A is inside `sell`, a call by B to `canSell` {{=is blocked until A leaves sell|runs at the same time as sell|throws an exception}}.

After A's `canSell` returns `true`, and before A's `sell` starts, the lock of the counter is {{=free, so B can run canSell|still held by A}}.

So A and B {{=can both get true, and both sell|can never both get true}}.

In that run, `left` ends at {{=-2|1|4}}, and that state {{=breaks the invariant of TicketCounter|is a legal state of TicketCounter}}.

- **Each method is one critical section.** Inside `sell`, the read, the subtraction, and the write are one step, so no sale is lost.
- **The `if` is two critical sections.** The lock is released between them, so B can check while A is on its way to `sell`.
- **Both checks saw 4 tickets.** Then 4 - 3 - 3 = -2. The condition for the second `sell` was true when it was checked, and false when `sell` ran.
:::

:::check id=br5-two-safe-calls-q2
Which changes make the check and the sale one step, so that `left` can never go below 0?

One of the options uses this new method of `TicketCounter`:

```java
public synchronized boolean trySell(int n) {
    if (n > left) return false;
    left = left - n;
    return true;
}
```

- [ ] `left` is declared `volatile`.
- [x] Each cashier wraps its `if` in `synchronized (counter) { ... }`.
- [ ] Each cashier wraps its `if` in `synchronized (this) { ... }`, where `this` is the cashier's own `Runnable` object.
- [x] Each cashier calls `counter.trySell(3)` in place of its `if`.
- [ ] `canSell` loses its `synchronized`, so that a cashier never waits for the check.

- **The lock must be the one the counter's methods use,** which is the counter itself. Then no other thread can enter any method of the counter between the check and the sale.
- **`trySell` does the same from the inside:** the check and the sale sit in one synchronized method.
- **Each cashier has its own `Runnable` object,** so `synchronized (this)` there gives each thread a different lock, and they exclude nobody.
- **`volatile` makes each read and write visible.** It does not join a check and an action into one step.
- **An unsynchronized `canSell`** only adds a problem: it could read `left` while another thread is changing it.
:::
:::

## Waiting for the precondition

- **A method whose precondition is false has three choices:** throw an exception, try again in a loop (busy waiting, which wastes the processor), or wait. See [Waiting and liveness](topic:waiting-and-liveness).
- **`o.wait()` releases the lock of `o` and blocks the thread** until another thread calls `o.notifyAll()`. Before `wait` returns, the thread takes the lock again.
- **Both are called while holding the lock of `o`,** on the same object whose lock protects the condition.
- **The pattern has four parts,** and each one prevents a bug.

```java
synchronized (o) {
    while (!preCondition())
        o.wait();
    // change the state
    o.notifyAll();
}
```

| Part | Without it |
| --- | --- |
| `while`, not `if` | A woken thread goes on without rechecking, after another thread already used what it was waiting for |
| Check and action in one block | Another thread changes the object between the check and the action |
| Check and `wait` in one block | The wake-up arrives between the check and the `wait`, and is missed |
| `notifyAll`, not `notify` | The one thread that is woken may be one that cannot go on |

:::problem id=br5-drain-that-waits title="A coat check that waits" source="materials/notes/lecture-notes.docx.pdf" kind=exercise solution_origin=derived
- The museum's coat check has a fixed number of hooks. Each visitor is a thread.
- A visitor calls `hang()` to leave a coat, and later `collect()` to take it back.
- `hang` is written to wait when no hook is free.

```java
class CoatCheck {
    private int freeHooks;

    CoatCheck(int hooks) { freeHooks = hooks; }

    // invariant: freeHooks() >= 0
    public synchronized int freeHooks() { return freeHooks; }

    public synchronized void hang() throws InterruptedException {
        if (freeHooks == 0)
            wait();
        freeHooks--;
    }

    public synchronized void collect() {
        freeHooks++;
        notifyAll();
    }
}
```

Every hook is taken, so `freeHooks` is 0. Visitors V1 and V2 each call `hang()`, and both wait. Then visitor V3 calls `collect()` once.

:::check id=br5-drain-that-waits-q1
Follow the three visitors.

While V1 is inside `wait()`, the lock of the coat check is {{=free, so V2 and V3 can enter its synchronized methods|held by V1, so no other thread can enter}}.

`notifyAll()` in `collect` wakes {{=both V1 and V2|only one of them, chosen at random|only the one that waited longer}}.

Say V1 takes the lock first. It runs `freeHooks--`, and `freeHooks` is now {{=0|1|-1}}.

Then V2 takes the lock. Because of the `if`, V2 {{=goes on to freeHooks-- without checking again|checks freeHooks again and waits}}.

`freeHooks` ends at {{=-1, which breaks the invariant|0|1}}.

- **`wait` releases the lock.** Otherwise V3 could never get in to free a hook.
- **Both waiters wake, and continue one at a time.** Each must take the lock back before it returns from `wait`.
- **With `if`, a woken thread trusts a check it made long ago.** One hook was freed, and two coats were hung.
:::

:::check id=br5-drain-that-waits-q2
Complete a correct `hang`.

```java
public synchronized void hang() throws InterruptedException {
    {{=while|if}} (freeHooks == 0)
        {{=wait()|notifyAll()|Thread.sleep(100)}};
    freeHooks--;
}
```

- **`while` checks again every time the thread wakes,** while it holds the lock. V2 finds no free hook, and goes back to waiting.
- **`wait()` releases the lock while the thread is blocked.** `Thread.sleep` keeps the lock, so no visitor could ever enter `collect` to free a hook.
- **`notifyAll()` wakes other threads.** It does not make this thread wait.
:::

:::check id=br5-drain-that-waits-q3
`hang` now uses `while`. Every thread that waits on this coat check waits for the same thing, a free hook, and each `collect()` frees exactly one hook. Someone replaces `notifyAll()` in `collect` with `notify()`. What is the result?

- [ ] `freeHooks` can drop below 0 again.
- [ ] The woken visitor does not take the lock back, so two threads can be inside `hang` together.
- [x] The class is still correct: one freed hook wakes one waiter, and any waiter can use it.
- [ ] A visitor can stay in `wait()` forever while a hook is free.

- **`notify` wakes one waiting thread, chosen at random.** That is safe only when every waiter waits for the same condition, so whichever one wakes can go on.
- **Here that is true.** If a newly arrived visitor takes the hook first, the woken one checks again in its `while` and waits, and no hook is left unused.
- **It stops being true with a second kind of waiter.** Suppose a cleaner waited for all the hooks to be free. Then `notify` could wake the cleaner, who cannot go on, while a visitor who could use the hook keeps sleeping.
- **A woken thread always takes the lock back** before it returns from `wait`, with `notify` and with `notifyAll`.
:::
:::

## When threads stop making progress

- **Safety says nothing bad happens. Liveness says something good eventually happens.** A program can keep every invariant and still be stuck.
- **Deadlock:** a group of threads is blocked, and only threads of the same group could release them.
- **Deadlock on locks:** T1 holds lock X and wants Y, while T2 holds Y and wants X. **The standard fix is resource ordering:** every thread takes the locks in the same global order, so a cycle cannot form.
- **Deadlock on preconditions:** every thread is in `wait()`, for a condition that only another waiting thread could make true.
- **Starvation:** one thread never gets its turn while the others keep going. **Livelock:** threads keep running and reacting to each other, and nothing gets done.

:::problem id=br5-two-pumps title="Two guides, two tour groups" source="materials/notes/lecture-notes.docx.pdf" kind=exercise solution_origin=derived
- The museum runs guided tours. `moveTo` moves one visitor from one group to another.
- It changes the counts of both groups, so it locks both of them.

```java
class TourGroup {
    private final int id;          // different for every group, never changes
    private int visitors;

    TourGroup(int id, int visitors) { this.id = id; this.visitors = visitors; }

    public int id() { return id; }

    // moves one visitor from this group to the group other
    public void moveTo(TourGroup other) {
        synchronized (this) {
            synchronized (other) {
                if (visitors > 0) {
                    visitors--;
                    other.visitors++;
                }
            }
        }
    }
}
```

The group `red` has id 1 and the group `blue` has id 2. Each has 10 visitors. Thread T1 runs `red.moveTo(blue)` while thread T2 runs `blue.moveTo(red)`.

:::check id=br5-two-pumps-q1
T1 takes its first lock. Before T1 takes its second lock, T2 takes its first lock. What happens next?

T1 holds the lock of {{=red|blue}} and is blocked waiting for {{=blue|red}}.

T2 holds the lock of {{=blue|red}} and is blocked waiting for {{=red|blue}}.

This is a {{=deadlock|starvation|livelock}}.

The groups now hold {{=10 and 10 visitors|9 and 11 visitors|9 and 10 visitors}}.

- **A cycle of two:** each thread holds what the other needs, and neither will let go.
- **Not a livelock:** the threads are blocked, not running. **Not starvation:** no other thread keeps winning. Nobody moves at all.
- **No count is wrong.** No visitor moved. The objects are fine, but the two threads will never finish.
:::

:::check id=br5-two-pumps-q2
Which changes prevent the deadlock, and still let no other thread touch either group in the middle of a move?

- [ ] Swap the two `synchronized` lines, so that `other` is locked first.
- [x] Lock the group with the smaller `id` first, whichever of the two is `this`.
- [ ] Delete the inner `synchronized (other)` line, and keep only the lock on `this`.
- [x] Replace the two nested blocks with one `synchronized (moveLock) { ... }`, where `moveLock` is one `static final Object` of `TourGroup` that every call of `moveTo` uses.
- [ ] Declare the field `visitors` as `volatile`.

- **Resource ordering:** with the order by `id`, T1 and T2 both lock `red` first. The second thread waits while holding nothing, and the first one finishes.
- **One lock for all the groups:** a thread never waits while it holds another lock, so no cycle can form. The cost: two moves on four unrelated groups now wait for each other.
- **Swapping the lines** only swaps which thread takes which lock. The cycle is still there.
- **Deleting the inner block** does remove the deadlock, but `other.visitors++` now runs without the lock of `other`. Two threads that move visitors into the same group can lose an update.
- **`volatile` takes no lock.** It changes neither who waits for whom, nor the lost update.
:::
:::
