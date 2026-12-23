---
id: waiting
title: Waiting for a condition
blurb: "How a thread waits until another thread makes its precondition true: why spinning and sleeping fail, wait and notify, the four rules of the waiting pattern, and producers and consumers."
sources:
  - "materials/notes/lecture-notes.pdf"
  - "materials/lectures/lecture-07-back-to-java.pptx"
  - "materials/lectures/lecture-08-concurrency.pptx"
  - "materials/sessions/ps-05.pptx"
  - "materials/sessions/ps-07.pptx"
  - "materials/sessions/ps-05-dolav.pptx"
  - "materials/sessions/ps-07-dolav.pptx"
  - "materials/exams/exam-2024-b.pdf"
  - "materials/exams/exam-2024-b-solution.pdf"
---

In [Synchronization](topic:synchronization) you learned to protect an object with a lock, so that only one thread at a time runs inside a critical section. That solved one problem: two threads that damage an object by changing it together.

This chapter solves the next problem. A thread gets the lock, enters, and finds that it **cannot do its job yet**. It wants to remove an item from a queue, and the queue is empty. Nothing is wrong with the program: another thread will add an item soon. The thread simply has to **wait** for it. Waiting sounds easy, and it is surprisingly easy to get wrong.

The chapter goes in this order:

1. **Background: exceptions in Java,** because the code of this chapter throws and catches them all the time.
2. **An operation that cannot proceed,** and the bounded queue that serves as the running example.
3. **Three wrong ways to wait,** and what each one teaches.
4. **The right way:** `wait` and `notify`, and the pattern that every correct wait follows, with its four rules.
5. **Producers and consumers,** the classic design built on that pattern.

The next chapter, [Synchronizers and liveness](topic:liveness), builds tools on top of the pattern, and shows what happens when threads wait for each other forever.

## Background: exceptions in Java

When something goes wrong while a Java method runs, the method **throws an exception** (חריגה): it stops, and hands an object that describes the problem to whoever called it.

### What happens to a thrown exception

A thrown exception travels **up the call stack**, method by method, until it reaches a `catch` that matches it. Every method on the way stops at once. If no method catches it, not even `main`, the JVM ends the thread and prints the exception.

Here `main` calls `average`, and `average` divides by zero.

```java
static int average(int sum, int count) {
    return sum / count;                    // count is 0: throws ArithmeticException
}

public static void main(String[] args) {
    try {
        System.out.println(average(10, 0));
        System.out.println("printed");     // skipped
    } catch (ArithmeticException e) {
        System.out.println("no numbers");  // runs
    }
}
```

The division throws. `average` has no `catch`, so the exception leaves it and arrives in `main`, inside the `try`. The rest of the `try` is skipped, and the matching `catch` runs. The program prints only `no numbers`.

### Three kinds of exception

The compiler does not treat all exceptions the same way.

:::definition id=def-exception title="How Java classifies exceptions" source="materials/lectures/lecture-07-back-to-java.pptx"

- **Checked exceptions:** these inherit from `java.lang.Exception` but not from `RuntimeException`. They stand for failures that a correct program should still expect, such as a missing file. The compiler requires every method to catch each one with `try-catch`, or to declare it with `throws`.
- **Unchecked exceptions:** these inherit from `RuntimeException`. They stand for bugs in the program, such as `NullPointerException` and `IndexOutOfBoundsException`. A method may leave them undeclared.
- **Errors:** these inherit from `java.lang.Error`. They stand for severe failures of the JVM, such as `OutOfMemoryError`. Ordinary application code leaves them uncaught.
:::

So a checked exception is part of a method's signature. A method that might throw one says so, and its caller has to decide what to do about it:

```java
void load(String name) throws FileNotFoundException {   // declares it
    FileReader in = new FileReader(name);                // may throw it
    ...
}
```

You will meet one checked exception again and again in this chapter: **`InterruptedException`**. Every method that makes a thread wait (`wait`, `sleep`, `join`) declares it, which is why so many methods below end with `throws InterruptedException`. The section on cancellation explains what it means.

To **write your own exception**, extend a class. `extends Exception` makes it checked, and `extends RuntimeException` makes it unchecked.

:::check id=chk-checked
A method calls an API that throws `java.io.FileNotFoundException`, a checked exception. What does the compiler require?

- [ ] Nothing, because only `Error` is mandatory
- [x] A `try/catch` for this exception, or a `throws` clause
- [ ] A `finally` block and no `catch`

Checked exceptions are part of the method's type. Unchecked exceptions and `Error` stay outside that type.
:::

### Cleaning up: finally and try-with-resources

Sometimes code must run **no matter how** a block ends, for example to close a file. That is the job of `finally`. Its block runs whenever control leaves the `try`: when the `try` finished normally, when an exception was thrown, and also on `return`, `break`, or `continue`.

```java
try {
    work();
} finally {
    System.out.println("always printed");
}
```

Closing a resource by hand in `finally` is clumsy, because `close` can throw an exception of its own, so the `finally` needs another `try/catch` inside it. Java has a shorter form, **try-with-resources**. A resource that is opened in the parentheses is closed automatically on every exit from the block.

```java
try (BufferedReader in = new BufferedReader(new FileReader("grades.txt"))) {
    System.out.println(in.readLine());
}   // in.close() runs here, on every exit
```

It works with every class that implements `AutoCloseable`. One detail: if the block throws, and then `close` throws too, the first exception is the one that propagates. The second is **suppressed**: it is attached to the first, and `getSuppressed()` returns it. If only `close` throws, its exception simply propagates.

### Recap: exceptions

- A thrown exception climbs the call stack until a matching `catch`. With no `catch` anywhere, the thread ends.
- Checked exceptions must be caught or declared. Unchecked exceptions and errors need neither.
- `finally` always runs. try-with-resources closes resources for you.

## An operation that cannot proceed

Now to the subject itself. Recall from [Safety and correctness](topic:design-by-contract) that an operation has a **precondition**: something that must be true before it runs. `remove` on a queue needs a queue that is not empty. What should a method do when its precondition is false?

It has four choices:

- **Stop the program** (`System.exit`).
- **Carry on as if nothing happened** (an empty `catch`).
- **Pass the problem up** to the caller, by throwing an exception.
- **Try again later.**

In a program with one thread, the last choice is pointless. If the queue is empty now, it will be empty forever, because the only thread that could fill it is the one standing here. So a serial program throws:

```java
public void add(T obj) {
    if (lst.size() == capacity)
        throw new RuntimeException("full queue");
    lst.add(obj);
}
```

In a concurrent program, trying again makes sense. **Another thread may make the precondition true.** A full queue is usually a temporary state: some other thread is about to remove an item.

### The running example: a bounded queue

The whole first half of the chapter uses one example. A **bounded queue** holds at most `capacity` items. Some threads call `add`, and others call `remove`.

- `add` needs room: its precondition is `lst.size() < capacity`.
- `remove` needs an item: its precondition is `lst.size() > 0`.

We want `add` on a full queue to **wait** until there is room, and `remove` on an empty queue to wait until there is an item. A method like this, which does not run its action until a condition holds, is called a **guarded method** (שיטה מוגנת). The question for the next two sections is how to write the waiting.

## Three wrong ways to wait

Each of these attempts looks reasonable. Each fails for a reason that teaches something about the right solution.

### Attempt 1: spin in a loop

The simplest idea: keep checking until the condition is true.

```java
public synchronized void add(T obj) {
    while (lst.size() == capacity);    // an empty loop: check again and again
    lst.add(obj);
}
```

Follow two threads on a full queue. T1 wants to add, and T2 wants to remove.

| Step | T1 (`add`) | T2 (`remove`) |
| --- | --- | --- |
| 1 | Takes the queue's lock | |
| 2 | Checks: the queue is full. Checks again. And again... | |
| 3 | | Calls `remove`. The lock is taken, so T2 is blocked |
| 4 | Still checking, still holding the lock | Still blocked |

T1 waits for room. Only T2 can make room. But T2 cannot enter, because T1 holds the lock while it spins. **The wait can never end.** On top of that, T1 burns the processor the whole time. Checking in a tight loop is called **busy waiting**.

### Attempt 2: sleep between the checks

Maybe the problem is only the wasted processor. Let the thread sleep between checks.

```java
public synchronized void add(T obj) throws InterruptedException {
    while (lst.size() == capacity)
        Thread.sleep(1000);
    lst.add(obj);
}
```

The processor is saved, but the real problem is still there. **`sleep` does not release the lock.** T1 now sleeps while holding it, and T2 is locked out exactly as before.

### Attempt 3: check without holding the lock

Then let go of the lock while waiting. Take it only for each short check, and again for the action.

```java
public void add(T obj) throws InterruptedException {
    while (isFull())              // isFull is synchronized
        Thread.sleep(1000);
    addNow(obj);                  // addNow is synchronized
}
```

Now T2 can get in and remove, so the wait can end. Two problems remain.

**It is slow to notice.** After T2 makes room, T1 may sleep for up to a second before it looks again. Shorter sleeps react faster and waste more processor. No sleep time is right.

**It is wrong.** The check and the action are two separate critical sections. Suppose the queue has one free place, and two threads T1 and T3 both add.

| Step | T1 | T3 | Free places |
| --- | --- | --- | --- |
| 1 | `isFull()` returns false | | 1 |
| 2 | | `isFull()` returns false | 1 |
| 3 | `addNow` | | 0 |
| 4 | | `addNow` | **-1** |

Both saw a free place, and both added. The queue is over capacity. This is the same bug as "check, then act" from [Synchronization](topic:synchronization): a check is worth nothing if the state can change before the action.

:::check id=chk-wl-sleep-lock
A thread calls `Thread.sleep(1000)` inside a `synchronized` method. During that second, the lock of the object is

- [ ] released, and taken again when the sleep ends
- [x] still held by the sleeping thread
- [ ] passed to the thread that has waited the longest

`sleep` only pauses the thread. It does not know about locks. Every other thread that needs this lock stays blocked for the whole second.
:::

### What a correct wait needs

Put the three failures together, and the requirements are clear. A thread that waits must:

1. **Release the lock while it waits,** so another thread can come in and change the object (attempts 1 and 2 failed here).
2. **Use no processor while it waits,** and wake up as soon as something changes, with no delay (attempt 3 was slow).
3. **Check and act in one critical section,** so nothing can change between the check and the action (attempt 3 was wrong).

Requirements 1 and 3 seem to fight each other. The thread must hold the lock from the check to the action, and yet give it up in the middle. No ordinary code can do that. The thread needs to say to the run-time environment: "Block me, **release the lock** while I am blocked, wake me when someone changes this object, and give me the lock back before I continue."

Busy waiting and sleep-and-check are not useless, by the way. They are wrong here, around a lock. Spinning reacts with no delay, so it fits waits that are expected to be very short, as in the CAS spin lock of [Synchronization](topic:synchronization).

### Recap: why the simple ways fail

- A guarded method waits until its precondition is true.
- Waiting while holding the lock can never end: nobody else can get in to change the object.
- Checking outside the lock is slow, and the check can be out of date by the time the thread acts.
- A correct wait releases the lock, sleeps until it is told about a change, and checks again with the lock.

## wait and notify

Java provides exactly that request, through methods that every object has.

### A room with a waiting room

Think of an object as a room with one key. The key is the object's lock: only the thread that holds it is inside the room. Now add a **waiting room** next to it.

- A thread inside the room that cannot continue goes to the waiting room, and **leaves the key behind**. That is `wait`.
- A thread that changed something in the room calls into the waiting room: "Things have changed, come and look." That is `notify`.
- A thread that was called does not walk straight back in. It has to get the key again, like everyone else. Only then does it continue from where it stopped.

The lock together with the waiting room is called the object's **monitor**. Every Java object has one.

### The three methods

All three belong to `Object`, so they can be called on any object `o`. All three may be called **only inside `synchronized (o)`**, by the thread that holds the lock of `o`.

| Method | What it does |
| --- | --- |
| `o.wait()` | Releases the lock of `o`, and blocks the current thread until someone notifies `o`. Before it returns, it takes the lock again |
| `o.notify()` | Wakes **one** thread that waits on `o`. Which one is not defined |
| `o.notifyAll()` | Wakes **all** the threads that wait on `o` |

Two details matter later. First, `notify` and `notifyAll` do not release the lock. The notifying thread keeps it until it leaves its `synchronized` block, and only then can a woken thread take it. Second, if nobody is waiting, a notification does nothing, and it is **not saved** for a thread that starts waiting later.

### The bounded queue, done right

The rule of use is short: **call `wait` while the precondition is false, and call `notifyAll` after every change.**

```java
public synchronized void add(T obj) throws InterruptedException {
    while (lst.size() == capacity)
        wait();                   // releases the lock while waiting
    lst.add(obj);
    notifyAll();                  // the queue changed: wake the waiters
}

public synchronized T remove() throws InterruptedException {
    while (lst.size() == 0)
        wait();
    T ret = lst.remove(0);
    notifyAll();
    return ret;
}
```

Follow it on an **empty** queue. T2 wants to remove, and a moment later T1 adds the number 7.

| Step | T1 (`add(7)`) | T2 (`remove`) | The lock |
| --- | --- | --- | --- |
| 1 | | Takes the lock. The queue is empty | T2 |
| 2 | | Calls `wait()`: releases the lock and blocks | free |
| 3 | Takes the lock. There is room | Waiting | T1 |
| 4 | Adds 7, calls `notifyAll()` | Woken, but needs the lock | T1 |
| 5 | Leaves `add` | Takes the lock | T2 |
| 6 | | Checks the `while` again: one item. Removes 7 | T2 |

Compare with attempt 1. In step 2, T2 gave up the lock, so in step 3, T1 could get in. That one difference is the whole point of `wait`.

All three requirements hold. The lock is released during the wait. The waiting thread uses no processor, and wakes up as soon as the queue changes. And the check and the action are in one `synchronized` method, so when T2 passes the `while` in step 6, it holds the lock, and the item cannot disappear before it is removed.

:::check id=chk-wl-wait-releases
A thread is inside `synchronized (q)` and calls `q.wait()`.

While it waits, the lock of `q` is {{=free for other threads|still held by the waiting thread}}.

When another thread calls `q.notifyAll()`, the waiting thread {{=must first take the lock of q again|continues at once, together with the notifying thread}}.

`wait` gives up the lock so that another thread can change the object. A woken thread competes for the lock like any other thread, and continues only after it gets it.
:::

## The waiting pattern and its four rules

Every correct wait in this course has the same shape. Only the object `o` and the condition change.

```java
synchronized (o) {
    while (!preCondition())
        o.wait();
    ... // the action: change the state
    o.notifyAll();
}
```

There are four rules in these few lines. Each one prevents a specific bug, and the best way to remember a rule is to see what breaks without it.

### Rule 1: while, not if

A thread that wakes up must **check the condition again**.

```java
public synchronized T remove() throws InterruptedException {
    if (lst.size() == 0)          // bug: if
        wait();
    return lst.remove(0);
}
```

The queue is empty. T2 and T3 both wait in `remove`. T1 adds one item and calls `notifyAll`.

| Step | T2 | T3 | Items |
| --- | --- | --- | --- |
| 1 | Woken. Takes the lock first | Woken. Waits for the lock | 1 |
| 2 | Continues after the `if`. Removes the item | | 0 |
| 3 | | Takes the lock. Continues after the `if` | 0 |
| 4 | | Removes from an **empty** queue: a crash | |

Being woken means "something changed", not "your condition is true". Between the notification and the moment T3 got the lock, T2 took the item. With `while`, T3 checks again in step 3, finds the queue empty, and goes back to waiting.

There is a second reason. Java allows a thread to wake up from `wait` with **no notification at all** (a "spurious wakeup"). A `while` handles that too.

### Rule 2: the check and the action in one critical section

```java
synchronized (this) { while (lst.size() == capacity) wait(); }
synchronized (this) { lst.add(obj); notifyAll(); }      // bug: two blocks
```

This is attempt 3 again, in a new costume. The queue has one free place. T1 and T2 both pass the check in the first block, both leave it, and then both add. The queue is over capacity. A check is meaningful only if nothing can change between it and the action.

### Rule 3: the check and the wait in one critical section

Suppose a thread could check the condition, release the lock, and only then start to wait. The queue is full, and T1 wants to add.

| Step | T1 (`add`) | T2 (`remove`) |
| --- | --- | --- |
| 1 | Checks: the queue is full. Decides to wait | |
| 2 | | Removes an item. Calls `notifyAll`: nobody is waiting, so nothing happens |
| 3 | Starts waiting | |

T1 now waits for a change that **already happened**. If T2 never comes back, T1 waits forever, next to a queue with room in it. This is called a **lost notification**. Because the check and the `wait` are in one `synchronized` block, T2 cannot slip in between them. Java enforces this rule: calling `wait` without holding the lock throws `IllegalMonitorStateException`.

### Rule 4: notifyAll, not notify

`notify` wakes one thread, and it may be the wrong one. Take a queue of capacity 1 that uses `notify` everywhere. Follow the waiting room.

| Step | What happens | Items | In the waiting room |
| --- | --- | --- | --- |
| 1 | Consumers C1 and C2 call `remove` on the empty queue, and wait | 0 | C1, C2 |
| 2 | Producer P1 adds an item. Its `notify` wakes C1 | 1 | C2 |
| 3 | Before C1 gets the lock, producer P2 calls `add`. The queue is full, so P2 waits | 1 | C2, P2 |
| 4 | C1 removes the item. Its `notify` happens to wake **C2** | 0 | P2 |
| 5 | C2 finds the queue empty, and waits again | 0 | P2, C2 |

The queue is empty, and P2 has an item to add, but P2 was never woken. If no other thread arrives, P2 and C2 sleep forever. The notification in step 4 was meant for a producer ("there is room now"), and it was wasted on a consumer.

`notifyAll` cannot fail this way. It wakes everyone, each thread checks **its own** condition in its `while`, and the ones that cannot continue go back to waiting.

**When is `notify` enough?** Only when both of these hold: every waiting thread waits for the **same** condition, and one change lets only **one** of them continue. Then any thread is the right one to wake. You will see such a case in the semaphore, in [Synchronizers and liveness](topic:liveness). When in doubt, use `notifyAll`. It is never wrong, only sometimes slower.

:::check id=chk-wl-while-if
Three threads wait in `remove` on an empty queue. One item is added, and `notifyAll` is called. With the correct pattern, what happens?

- [ ] All three remove the item
- [x] One removes the item, and the other two check again and go back to waiting
- [ ] Only one thread wakes up, because there is only one item

`notifyAll` wakes all three. They take the lock one at a time. The first finds the item. The others repeat the `while`, find the queue empty, and wait again.
:::

### On which object to wait

The rule: **wait and notify on the same object whose lock protects the condition.** That gives one version for each lock protocol from [Synchronization](topic:synchronization).

**Protocol A, one lock for the whole object.** The methods are `synchronized`, so the lock is `this`, and the calls are `this.wait()` and `this.notifyAll()`. That is the queue above.

**Protocol B, a lock for each group of fields.** Wait on the lock of the group that the condition reads. A `Point` that may not leave a box has one lock for `x` and one for `y`. A move upward waits on `lockY`:

```java
public void up() throws InterruptedException {
    synchronized (lockY) {
        while (y == maxY)
            lockY.wait();
        y++;
        lockY.notifyAll();
    }
}
```

A thread that is stuck in `up` holds nothing while it waits, and it never delays moves in `x`, which use `lockX`.

**Protocol C, one lock for several objects.** Wait on the one lock object that stands for all of them: `lockL1L2.wait()` and `lockL1L2.notifyAll()`, inside `synchronized (lockL1L2)`.

### The same pattern without wait and notify

`wait` and `notify` are not magic. The pattern can be built by hand from simpler tools, and seeing it once makes clear what each part does. Suppose `synchronized` is not allowed, and the lock is the CAS spin lock of [Synchronization](topic:synchronization): an `AtomicBoolean` that is taken with `compareAndSet(true, false)`. A thread that must wait then does three things, and they match the pattern one to one:

| The pattern | Built by hand |
| --- | --- |
| Check the condition under the lock, in a `while` | The same, with the CAS lock |
| `wait()`: release the lock and become blocked | Add yourself to a list of waiting threads, release the lock, and go to `sleep` |
| Continue after waking | Take the CAS lock again, and go around the `while` |
| `notifyAll()` after the change | Still under the lock, call `interrupt()` on every thread in the list, which ends its sleep |

Leave out any one part and the mechanism is wrong, for the same reasons as the four rules.

### Recap: the waiting pattern

- The pattern: lock, `while (!condition) wait()`, act, `notifyAll()`, unlock.
- `while`, because waking up does not mean the condition is true.
- One critical section from the check to the action, and from the check to the `wait`.
- `notifyAll`, because `notify` may wake a thread that cannot use the change.
- Wait on the object whose lock protects the condition.

## Producers and consumers

The bounded queue is the heart of a classic design, the **producers-consumers** problem (יצרנים-צרכנים). Some threads produce items, others consume them, and a queue sits between them.

- **A producer** adds items, and blocks while the queue is full.
- **A consumer** removes items, and blocks while the queue is empty.

The queue does two jobs. It passes the items along safely. It also **balances the speeds**: a fast producer is slowed down when the queue fills up, and a fast consumer rests when it empties. Neither side has to know anything about the other.

Think of a kitchen. Cooks put plates on a shelf, and waiters take plates from it. When the shelf is full, the cooks pause. When it is empty, the waiters pause. Nobody has to hand a plate directly to anybody.

Java already has this queue. The interface is `BlockingQueue<T>`, and one class that implements it is `ArrayBlockingQueue`. Its `put` and `take` wait exactly as the `add` and `remove` above.

```java
BlockingQueue<Integer> queue = new ArrayBlockingQueue<>(10);

Runnable producer = () -> {
    try { for (int i = 0; i < 100; i++) queue.put(i); }      // blocks while full
    catch (InterruptedException e) { }
};
Runnable consumer = () -> {
    try { while (true) System.out.println(queue.take()); }  // blocks while empty
    catch (InterruptedException e) { }
};

new Thread(producer).start();
new Thread(consumer).start();
```

The producer puts 100 numbers. Whenever it gets 10 ahead of the consumer, `put` blocks until the consumer takes one. Whenever the consumer catches up, `take` blocks until the next number arrives. The next section uses this design once more: a thread pool is a queue of tasks with worker threads as the consumers.

### A thread pool built from a queue

An executor such as `Executors.newFixedThreadPool(4)` can look like magic. The practical session builds a small one, and it is only producers and consumers. The producers are the threads that call `submit`. The consumers are the pool's worker threads. The items are tasks.

In the code, look at what a worker does in its loop, and at how it learns that it should finish.

```java
class ThreadPool {
    private static final Runnable STOP = () -> { };      // a special task: "go home"

    private final BlockingQueue<Runnable> tasks = new LinkedBlockingQueue<>();   // no size limit
    private final List<Thread> workers = new LinkedList<>();
    private boolean closed = false;

    ThreadPool(int numThreads) {
        for (int i = 0; i < numThreads; i++) {
            Thread worker = new Thread(() -> work());
            workers.add(worker);
            worker.start();
        }
    }

    private void work() {
        try {
            while (true) {
                Runnable task = tasks.take();            // blocks while there are no tasks
                if (task == STOP) return;
                try { task.run(); }
                catch (RuntimeException e) { e.printStackTrace(); }
            }
        } catch (InterruptedException e) { }
    }

    public synchronized void submit(Runnable task) {
        if (closed) throw new IllegalStateException("the pool is closed");
        tasks.add(task);
    }

    public synchronized void shutdown() {
        if (closed) return;
        closed = true;
        for (int i = 0; i < workers.size(); i++) tasks.add(STOP);
    }

    public void awaitTermination() throws InterruptedException {
        for (Thread worker : workers) worker.join();
    }
}
```

- **An idle worker costs nothing.** `take` blocks while the queue is empty, so the worker does not spin.
- **One `STOP` for each worker.** A worker that takes `STOP` leaves the loop, so it can never take a second one. With 4 workers and one `STOP`, three workers would wait forever.
- **Every submitted task still runs.** The queue is first in, first out, and the `STOP` tasks enter last.
- **`submit` and `shutdown` share one lock.** Without it, a task could pass the `closed` check, and then enter the queue behind the `STOP` tasks, where nobody would run it.
- **The inner `catch` protects the worker.** Without it, one task that throws a `RuntimeException` would end the thread, and the pool would lose a worker.

This way of stopping a consumer, a special item in the queue, is often called a **poison pill**.

## What we learned

**Exceptions.** A thrown exception climbs the call stack until a matching `catch`. Checked exceptions must be caught or declared, and `InterruptedException` is one of them. `finally` always runs.

**Waiting.** A thread that cannot continue must not spin and must not sleep with the lock, because the thread that could change the object can never get in. It calls `wait`, which releases the lock and blocks it until another thread changes the object and calls `notifyAll`.

**The pattern.** Lock; `while (!condition) wait()`; act; `notifyAll()`; unlock. The `while` rechecks after waking. One critical section covers the check, the wait, and the action. `notifyAll` makes sure the right thread is woken. Wait on the object whose lock protects the condition.

**Producers and consumers.** A bounded queue between the two sides passes items safely and balances their speeds. Java has it ready as `BlockingQueue`. A thread pool is the same design, with tasks as the items.

| I need to... | Use |
| --- | --- |
| Wait until a condition is true | `while (!condition) wait();` inside `synchronized` |
| Tell waiting threads about a change | `notifyAll()` |
| Pause without giving up the lock | `sleep`, and never while others need the lock |
| Pass items between threads | A bounded queue, such as `ArrayBlockingQueue` with `put` and `take` |
| Tell consumers that no more items will come | A special last item, one for each consumer |

- **Next:** [Synchronizers and liveness](topic:liveness) builds semaphores and reader-writer locks on top of this pattern, shows how to stop a thread, and explains deadlock, livelock, and starvation.

## Practice

:::problem id=ps5-checked-exception title="An expired badge at the gym door" source="materials/sessions/ps-05.pptx" kind=exercise solution_origin=derived
A gym door checks membership badges.

- **`BadgeExpiredException`** is written by the programmer, and extends `Exception`.
- **The calls:** `main` calls `enter`, and `enter` calls `check`.
- **(A)** marks a place in the code that a question fills in.

```java
class BadgeExpiredException extends Exception {
    BadgeExpiredException(String msg) { super(msg); }
}

class GymDoor {
    static void check(int daysLeft) throws BadgeExpiredException {
        if (daysLeft <= 0)
            throw new BadgeExpiredException("badge expired");
    }

    static void enter(int daysLeft) throws BadgeExpiredException {
        try {
            check(daysLeft);
            System.out.println("welcome");
        } finally {
            System.out.println("log");
        }
    }

    public static void main(String[] args) /* (A) */ {
        enter(0);
        System.out.println("done");
    }
}
```

:::check id=ps5-checked-exception-q1
`BadgeExpiredException` is {{=a checked|an unchecked}} exception, because it extends {{=Exception but not RuntimeException|RuntimeException|Error}}.

`main` has no `catch`. To compile, `main` must {{=declare that it throws it|declare the arithmetic exception|do nothing}}.

- A checked exception must be caught or declared by every method it can leave.
:::

:::check id=ps5-checked-exception-q3
(A) is filled in correctly, and the program runs. `main` calls `enter(0)`. What does the program print with `System.out.println` before the JVM stops it and reports the exception?

- [ ] `welcome`, then `log`, then `done`
- [ ] `log`, then `done`
- [x] Only `log`
- [ ] Nothing at all

- **`check(0)` throws,** so the line that prints `welcome` is skipped.
- **`finally` still runs** on the way out of `enter`, and prints `log`.
- **Nobody catches the exception.** It leaves `enter`, then leaves `main` before `done` is printed. The JVM then ends the thread and prints the exception with its stack trace.
:::
:::

:::problem id=ps7-wait-vs-spin title="A printer that waits for paper" source="materials/sessions/ps-07.pptx" kind=exercise solution_origin=derived
A printer thread needs paper from a `PaperTray`. The tray is empty, so the printer thread must wait. Some time later, a second thread calls `refill(50)`.

- **Three versions:** the class has three versions of the waiting method, A, B and C.
- **The lock:** `hasPaper`, `refill` and version C are `synchronized`. Versions A and B are not, so they hold the tray's lock only during each short call to `hasPaper`.

```java
class PaperTray {
    private int sheets = 0;

    public synchronized boolean hasPaper() { return sheets > 0; }

    public synchronized void refill(int n) { sheets += n; notifyAll(); }

    // version A
    public void waitForPaperA() {
        while (!hasPaper());              // an empty loop body
    }

    // version B
    public void waitForPaperB() throws InterruptedException {
        while (!hasPaper())
            Thread.sleep(200);            // 200 milliseconds
    }

    // version C
    public synchronized void waitForPaperC() throws InterruptedException {
        while (sheets == 0)
            wait();
    }
}
```

:::check id=ps7-wait-vs-spin-q1
Version A is {{=busy waiting|sleep and check|a guarded wait}}. Version B is {{=sleep and check|busy waiting|a guarded wait}}.

The only version in which the printer thread is blocked, and checks nothing until `refill` runs, is {{=C|A|B}}.

- **A, busy waiting:** the thread tests the condition again and again in a tight loop, and burns the processor.
- **B, sleep and check:** the thread tests, sleeps 200 milliseconds, and tests again. It may notice the paper up to 200 milliseconds late.
- **C, `wait`:** the thread is blocked until another thread calls `notifyAll` on the tray. It uses no processor time while it waits.
:::

:::check id=ps7-wait-vs-spin-q3
A programmer adds `synchronized` to version B, and reads `sheets` directly:

```java
public synchronized void waitForPaperB() throws InterruptedException {
    while (sheets == 0)
        Thread.sleep(200);
}
```

The tray is empty, and the printer thread calls this method. What happens?

- [ ] It works like version C, because `sleep` releases the lock the way `wait` does
- [ ] It works, but it sees the paper up to 200 milliseconds late
- [x] The thread sleeps while it holds the tray's lock, so `refill` can never enter, and the loop never ends
- [ ] It does not compile, because `sleep` is not allowed inside a `synchronized` method

- **`sleep` does not release any lock.** Only `wait` releases the lock.
- **`refill` is `synchronized` on the same tray,** so the refilling thread stays blocked at its entrance.
- **`sheets` stays 0 forever,** so the printer thread never leaves the loop.
:::

:::

:::problem id=prac-wait-queue title="A kitchen pass with room for a few plates" source="materials/notes/lecture-notes.pdf" kind=exercise solution_origin=derived
In a restaurant, cooks put ready plates on a shelf called the pass, and waiters take plates from it.

- **The rule:** `0 <= plates <= capacity` at all times.
- **A cook** calls `putPlate`, and waits while the pass is full.
- **A waiter** calls `takePlate`, and waits while the pass is empty.
- Each question changes one part of this class.

```java
class KitchenPass {
    private final int capacity;      // how many plates fit on the pass
    private int plates = 0;          // how many plates are on it now

    KitchenPass(int capacity) { this.capacity = capacity; }

    public synchronized void putPlate() throws InterruptedException {
        while (plates == capacity)
            wait();
        plates++;
        notifyAll();
    }

    public synchronized void takePlate() throws InterruptedException {
        while (plates == 0)
            wait();
        plates--;
        notifyAll();
    }
}
```

:::check id=prac-wait-queue-q1
A programmer writes `takePlate` with `if` instead of `while`:

```java
public synchronized void takePlate() throws InterruptedException {
    if (plates == 0)
        wait();
    plates--;
    notifyAll();
}
```

The pass is empty, and three waiters W1, W2 and W3 all wait in this `takePlate`. A cook puts one plate. No other thread calls anything.

When all three waiters have returned, `plates` is {{=-2|0|-1|1}}.

With the original `while`, {{=one waiter takes the plate, and the other two wait again|all three waiters wait again|all three waiters take a plate}}.

- **`notifyAll` wakes all three waiters.** They take the lock back one at a time.
- **With `if`,** a waiter that wakes up does not check again. The first takes the plate (0), the second goes on to `plates--` (-1), and so does the third (-2). The rule `plates >= 0` is broken.
- **With `while`,** the second and the third check again, find `plates == 0`, and go back to `wait`.
:::

:::check id=prac-wait-queue-q2
Now both methods call `notify()` instead of `notifyAll()`, and the pass is `new KitchenPass(1)`. It holds 1 plate, so it is full.

**Step 1:** cooks C1 and C2 call `putPlate`, and both wait.

**Step 2:** waiter W1 takes the plate. `plates` is 0, and its `notify()` wakes C1.

**Step 3:** before C1 gets the lock, waiter W2 calls `takePlate`, finds no plate, and waits.

**Step 4:** C1 puts its plate. `plates` is 1, and its `notify()` happens to wake C2.

No other thread arrives. Which of these are true now?

- [x] C2 finds the pass full and goes back to `wait`
- [ ] C2 puts its plate, so `plates` is 2 and the rule is broken
- [x] W2 keeps waiting, although a plate is on the pass
- [ ] `notify()` always wakes the thread that has waited the longest, so step 4 cannot happen
- [x] With `notifyAll()` in step 4, W2 would also wake up, find a plate, and take it

- **`notify` wakes one waiting thread, and which one is not defined.** In step 4 it woke another cook, C2, which can do nothing on a full pass.
- **The thread that could go on, W2, was never woken.** Now every thread waits, although the work could continue.
- **`notifyAll`** wakes every waiting thread, and each one checks its own condition in its `while`, so the right one gets through.
:::
:::

:::problem id=prac-wait-lost-signal title="A doorbell that nobody hears" source="materials/notes/lecture-notes.pdf" kind=exercise solution_origin=derived
A delivery thread rings a `Doorbell`, and a resident thread waits for the ring.

- **`ring`** records that a parcel arrived, and notifies.
- **`waitForRing`** should return once a parcel has arrived.
- The programmer wrote `waitForRing` without a condition: it always waits.

```java
class Doorbell {
    private boolean rang = false;

    public synchronized void ring() {
        rang = true;
        notifyAll();
    }

    // version 1
    public synchronized void waitForRing() throws InterruptedException {
        wait();
    }

    // version 2
    public synchronized void waitForRingChecked() throws InterruptedException {
        while (!rang)
            wait();
    }
}
```

:::check id=prac-wait-lost-signal-q1
The delivery thread calls `ring()` **first**. One second later, the resident thread calls version 1, `waitForRing()`. No other thread ever rings.

When `ring` ran, the number of threads it woke was {{=zero|one}}. The notification is then {{=gone|kept for the next thread that waits}}.

So the resident thread {{=waits forever|returns at once}}.

- **A notification wakes only threads that are already waiting.** Nobody was, so it did nothing.
- **Notifications are not stored.** A thread that calls `wait` later starts a fresh wait.
- **Version 1 has no condition,** so it has no way to know that the ring already happened.
:::

:::check id=prac-wait-lost-signal-q2
In the same order of events, the resident thread calls version 2, `waitForRingChecked()`, instead. What happens?

- [x] It reads `rang`, finds `true`, and returns without waiting
- [ ] It waits forever, because the notification is still lost
- [ ] It waits until the delivery thread rings a second time
- [ ] It throws an exception, because nobody is notifying

- **The field remembers what the notification cannot.** `ring` left `rang == true` behind.
- **Check the state before waiting.** That is why the pattern is a `while` around `wait`, never a bare `wait`.
:::
:::

:::problem id=dolav-ps7-thread-pool title="Closing time at the dish station" source="materials/sessions/ps-07-dolav.pptx" kind=exercise solution_origin=derived
- Three dishwashers are threads. Each one runs `work` in a loop, and takes jobs from one shared queue.
- `take` blocks while the queue is empty. The queue gives out jobs in the order they were added.
- `HOME` is a special job that means "go home".

```java
class DishStation {
    static final Runnable HOME = () -> { };
    final BlockingQueue<Runnable> jobs = new LinkedBlockingQueue<>();

    void work() throws InterruptedException {      // each of the 3 threads runs this
        while (true) {
            Runnable job = jobs.take();
            if (job == HOME) return;
            job.run();
        }
    }

    void close() { jobs.add(HOME); }
}
```

:::check id=dolav-ps7-thread-pool-q1
Five ordinary jobs are waiting in the queue, and the manager calls `close()` once. What happens in the end?

- [ ] All three dishwashers go home at once, and the five jobs are not done
- [ ] The five jobs are done, and all three dishwashers go home
- [x] The five jobs are done, one dishwasher goes home, and two wait forever
- [ ] One dishwasher goes home, and the five jobs are not done

- **The jobs come first.** `HOME` entered the queue last, so the five jobs are taken before it.
- **Only one thread can take the single `HOME`.** It returns and never comes back to the queue.
- **The other two block in `take`,** because no other item will ever arrive.
- **The fix:** `close` adds one `HOME` for each dishwasher.
:::

:::check id=dolav-ps7-thread-pool-q2
One ordinary job throws a `RuntimeException`, and nothing catches it. What happens to the dishwasher that ran it?

- [x] Its thread ends, so the station has one worker fewer
- [ ] It skips the job and takes the next one
- [ ] It puts the job back in the queue

- **The exception leaves `job.run()`,** and then leaves `work`, so the thread is over.
- **The other two keep working,** which makes this easy to miss. The station only becomes slower.
- **The fix:** catch the exception around `job.run()`, inside the loop.
:::
:::

:::problem id=exam-24b-q2 title="A thread barrier" source="materials/exams/exam-2024-b.pdf" kind=exam solution_origin=derived
A `Barrier` lets a fixed group of threads advance together, in phases.

- **`await`** means "I have finished the current phase". If some threads have not finished it yet, the caller is blocked until they do. When all have finished, all of them continue into the next phase.
- **The return value** is the caller's place among the threads that finished the phase: 1 for the first one, and `threadsNum` for the last one.
- **(A) and (B)** mark two places in the code that a question fills in.

```java
public class Barrier {
    private final int threadsNum;   // the number of threads in the group
    private int iDone;              // how many threads finished the current phase

    Barrier(int threadsNum) { this.threadsNum = threadsNum; this.iDone = 0; }

    public int await() throws InterruptedException {
        synchronized (this) {
            iDone++;
            int ret = iDone;
            if (iDone < threadsNum)
                /* (A) */;              // not everybody finished yet
            else {
                iDone = 0;              // the last thread: a new phase starts
                /* (B) */;
            }
            return ret;
        }
    }
}

Barrier barrier = new Barrier(3);   // shared by the threads T1, T2 and T3
```

:::check id=exam-24b-q2-q1
(A) is {{=this.wait()|this.notifyAll()|Thread.sleep(100)}}.

(B) is {{=this.notifyAll()|this.notify()|this.wait()}}, because {{=every waiting thread must continue into the next phase|only the thread that waited the longest may continue|the last thread must wait for the others too}}.

- **(A):** a thread that is not the last one must be blocked, and must release the barrier's lock so that the other threads can call `await`. Only `wait()` does both.
- **(B):** the last thread releases the whole group. `notify()` would wake only one of the waiting threads, and the others would stay blocked.
:::

:::check id=exam-24b-q2-q2
`T1` calls `barrier.await()`, then `T2`, then `T3`. Nothing else happens.

The call of `T1` returns {{=1|0|3}}, and the call of `T3` returns {{=3|0|1}}.

`T1` returns {{=only after T3 has called await|at once|as soon as T2 has called await}}. When all three calls have returned, `iDone` is {{=0|3|1}}.

- **`ret` is saved before the wait,** so each thread returns its own place: 1, 2 and 3.
- **`T1` and `T2` wait** because `iDone` is below 3 when they arrive.
- **`T3` is the last:** it sets `iDone` back to 0 for the next phase and wakes the other two.
:::

:::
