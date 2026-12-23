---
id: liveness
title: Synchronizers and liveness
blurb: "Semaphores, the fair semaphore, and the reader-writer lock built on wait and notify, how to stop a thread with interrupt, and the three ways threads get stuck: deadlock, livelock, and starvation."
sources:
  - "materials/notes/lecture-notes.pdf"
  - "materials/lectures/lecture-08-concurrency.pptx"
  - "materials/sessions/ps-07.pptx"
  - "materials/sessions/ps-07-dolav.pptx"
  - "materials/sessions/ps-08.pptx"
  - "materials/sessions/ps-08-dolav.pptx"
  - "materials/exams/exam-2016-b.pdf"
  - "materials/exams/exam-2016-b-solution.pdf"
  - "materials/exams/exam-2018-b.pdf"
  - "materials/exams/exam-2018-b-solution.pdf"
---

In [Waiting for a condition](topic:waiting) you learned to wait correctly. A thread that cannot continue calls `wait` inside a `while` loop, in one critical section with the check and the action, and every change ends with `notifyAll`:

```java
synchronized (o) {
    while (!preCondition())
        o.wait();
    ... // the action: change the state
    o.notifyAll();
}
```

This chapter does two things with that pattern. First it **builds tools** on top of it: objects whose whole job is to decide which threads may continue. Then it looks at what happens when waiting goes wrong, and threads stop making progress.

The chapter goes in this order:

1. **Synchronizers:** the semaphore, the fair semaphore, and the reader-writer lock, and the ready-made versions in Java.
2. **Cancellation:** how to stop a thread that may be in the middle of waiting.
3. **Liveness:** deadlock, livelock, and starvation, each with an example and a fix.
4. **The dining philosophers,** one story that shows all three failures.
5. **How to tell the three failures apart** in a piece of code.

## Synchronizers built on waiting

So far you have two ways to protect a critical section: `synchronized`, where a thread that cannot enter is blocked, and CAS, where it keeps running and retries. `synchronized` is simple, but it has four limits.

1. **The lock is tied to a block.** It is taken where the block starts and released where it ends. You cannot take it in one method and release it in another.
2. **You cannot try.** A thread that asks for a taken lock is blocked. It cannot say "if it is taken, I will do something else".
3. **Only one thread may be inside.** There is no way to allow, say, five.
4. **There is no fairness.** The thread that has waited the longest is not necessarily the next one in.

With `wait` and `notify` you can build your own **synchronizers**, objects whose job is to control which threads may continue, and remove each of these limits.

### The semaphore

Think of a parking lot with 5 places and a gate. A car that arrives when a place is free drives in, and one fewer place is free. A car that arrives when the lot is full waits at the gate. A car that leaves frees a place, and one waiting car may enter.

A **semaphore** is that gate. It holds a number of **permits**. A thread takes a permit to enter, and gives it back when it leaves.

```java
class Semaphore {
    private final int permits;    // how many may be inside together
    private int free;             // how many permits are left right now

    Semaphore(int permits) { this.permits = permits; this.free = permits; }

    public synchronized void acquire() throws InterruptedException {
        while (free == 0)
            wait();
        free--;
    }

    public synchronized void release() {
        if (free < permits)
            free++;
        notify();      // every waiter waits for the same thing: a free permit
    }

    public synchronized boolean tryAcquire() {
        if (free == 0) return false;
        free--;
        return true;
    }
}
```

- **`acquire`** takes a permit, and waits while there is none. It is the waiting pattern, with the condition `free > 0`.
- **`release`** gives a permit back and wakes one waiter. The `if` keeps `free` from growing past `permits`.
- **`tryAcquire`** never waits. It takes a permit if one is free, and otherwise returns `false` at once.

Why is `notify` enough here? `notify` is safe only when every waiting thread waits for the same condition, and one change lets only one of them continue. Both hold here. Every waiting thread waits for the same condition, a free permit. And one `release` frees one permit, so only one thread can continue. Any waiter is the right one to wake.

Follow three threads on `new Semaphore(2)`.

| Step | What happens | `free` | Waiting |
| --- | --- | --- | --- |
| 1 | T1 calls `acquire`, and gets a permit | 1 | |
| 2 | T2 calls `acquire`, and gets a permit | 0 | |
| 3 | T3 calls `acquire`. No permit, so it waits | 0 | T3 |
| 4 | T4 calls `tryAcquire`. It returns `false` at once | 0 | T3 |
| 5 | T1 calls `release`: `free` is 1, and T3 is woken | 1 | |
| 6 | T3 checks again, and takes the permit | 0 | |

Notice an important difference from a lock. In steps 1 and 2 the threads leave `acquire` right away, and the **lock** of the semaphore is free again. What T1 and T2 keep is a **permit**, which is only a number inside the semaphore. That is why two threads can be "inside" at once, and why `acquire` and `release` can sit in different methods.

The semaphore removes limits 1, 2, and 3. `acquire` and `release` are ordinary method calls that can be written anywhere. `tryAcquire` tries without waiting. And `permits` sets how many threads get in. With one permit, a semaphore is a lock:

```java
Semaphore sem = new Semaphore(1);

public void next() throws InterruptedException {
    sem.acquire();
    val++; val++;       // the critical section
    sem.release();
}
```

:::check id=chk-wl-semaphore
A `Semaphore(3)` is new. Five threads call `acquire`, one after another, and none calls `release`.

{{=Three|Five|One}} of them continue, and `free` is {{=0|3|-2}}.

Each `acquire` that finds `free > 0` takes one permit. The fourth and the fifth find `free == 0` and wait. `free` never goes below 0, because a thread decreases it only after the `while`.
:::

### A fair semaphore

Limit 4 is still there. When a permit is released, `notify` wakes some waiting thread, not the one that has waited the longest. Worse, a thread that arrives at that moment may take the permit before the woken thread gets the lock. An unlucky thread can wait a very long time.

A **fair semaphore** gives out permits in order of arrival. It keeps a line of the waiting threads, and a thread may take a permit only when it is **first in line**.

```java
List<Thread> waiting = new LinkedList<>();

public synchronized void acquire() throws InterruptedException {
    waiting.add(Thread.currentThread());         // join the end of the line
    while (free == 0 || waiting.get(0) != Thread.currentThread())
        wait();
    waiting.remove(0);                           // leave the line
    free--;
    if (free > 0 && !waiting.isEmpty())
        notifyAll();     // a permit is still free: let the next in line check
}

public synchronized void release() {
    if (free < permits)
        free++;
    notifyAll();
}
```

The condition now has two parts: there is a free permit, **and** I am first in line. Two things follow from that.

**`release` must use `notifyAll`.** The waiting threads no longer wait for the same condition. Each one waits for "I am first", and only one of them is. A `notify` might wake the third in line, which would check, see that it is not first, and wait again, while the first one sleeps on. With `notifyAll`, everyone checks, and exactly the first one continues.

**`tryAcquire` must respect the line too.** It returns `false` if anyone is waiting, even when a permit is free. Otherwise a thread could jump the line by trying instead of waiting.

### The reader-writer lock

A semaphore lets in a fixed **number** of threads. Often the right rule depends on **what** each thread wants to do. The classic case is data that is read often and changed rarely.

- Two threads that only **read** cannot disturb each other, so any number may read at once.
- A thread that **writes** needs the object to itself: no other writer, and no reader that might see a half-finished change.

A plain lock would make the readers wait for each other for no reason. The **reader-writer lock** has a separate lock and unlock for each kind of access, and counts who is inside.

```java
class ReaderWriter {
    private int activeReaders = 0;    // threads reading now
    private int activeWriters = 0;    // threads writing now: 0 or 1

    public synchronized void readLock() throws InterruptedException {
        while (!allowRead()) wait();
        activeReaders++;
    }
    public synchronized void readUnlock() { activeReaders--; notifyAll(); }

    public synchronized void writeLock() throws InterruptedException {
        while (!allowWrite()) wait();
        activeWriters++;
    }
    public synchronized void writeUnlock() { activeWriters--; notifyAll(); }

    protected boolean allowRead()  { return activeWriters == 0; }
    protected boolean allowWrite() { return activeWriters == 0 && activeReaders == 0; }
}
```

All four methods are the waiting pattern. The **policy**, who may enter when, lives in the two small methods at the bottom: a reader may enter when nobody writes, and a writer may enter when the object is empty.

A reader wraps its read in `rw.readLock()` and `rw.readUnlock()`. A writer wraps its change in `rw.writeLock()` and `rw.writeUnlock()`. Here is a short run.

| Step | What happens | Readers | Writers |
| --- | --- | --- | --- |
| 1 | R1 calls `readLock`, and enters | 1 | 0 |
| 2 | R2 calls `readLock`, and enters too | 2 | 0 |
| 3 | W1 calls `writeLock`. Readers are inside, so it waits | 2 | 0 |
| 4 | R1 and R2 call `readUnlock` | 0 | 0 |
| 5 | W1 is woken, checks again, and enters | 0 | 1 |
| 6 | R3 calls `readLock`. A writer is inside, so it waits | 0 | 1 |

**The first policy starves writers.** Suppose readers keep arriving. Before the last reader leaves, a new one enters, so `activeReaders` never drops to 0, and `allowWrite` is never true. The writer in step 3 could wait forever while the readers work happily.

**The second policy: waiting writers go first.** Count the writers that are waiting, and make new readers wait for them.

```java
public synchronized void writeLock() throws InterruptedException {
    waitingWriters++;
    while (!allowWrite()) wait();
    waitingWriters--;
    activeWriters++;
}

protected boolean allowRead() { return activeWriters == 0 && waitingWriters == 0; }
```

Once a writer waits, no new reader enters. The readers that are inside finish, and the writer gets in. But now the problem is turned around: if writers keep arriving, the **readers** starve.

**The third policy: balance.** Count `waitingReaders` the same way, and let readers in when more readers than writers are waiting.

```java
protected boolean allowRead() {
    return activeWriters == 0 && waitingReaders > waitingWriters;
}
```

| Policy | `allowRead` is true when | Who may starve |
| --- | --- | --- |
| 1. Readers first | No writer is inside | Writers |
| 2. Writers first | No writer is inside, and none is waiting | Readers |
| 3. Balanced | No writer is inside, and more readers than writers wait | Neither, in the usual case |

The lesson is bigger than this one class. Once the entry rule is a method of your own, you choose the policy, and every policy has a price.

:::check id=chk-wl-rw
With the first policy (`allowRead` checks only that no writer is inside), three readers are inside and one writer waits. A fourth reader calls `readLock`. It

- [x] enters at once, and the writer keeps waiting
- [ ] waits behind the writer
- [ ] enters, and pushes the writer out of the line

The first policy does not look at waiting writers at all. That is exactly why it can starve them.
:::

### The ready-made classes in Java

You will rarely write these classes yourself. Java's library has them in `java.util.concurrent`.

- **`ReentrantLock`:** an explicit lock with `lock`, `unlock`, and `tryLock`. `new ReentrantLock(true)` is a **fair** lock, which hands out the lock in the order the threads asked for it.
- **`ReadWriteLock`:** many readers at once, or a single writer. Use `rw.readLock().lock()` and `rw.writeLock().lock()`.
- **`Semaphore`:** `new Semaphore(5)` lets up to five threads in, with `acquire`, `tryAcquire`, and `release`.

One new danger comes with them. A `synchronized` block always releases its lock when the block ends, even when an exception is thrown inside it. An explicit lock is released only when you call `unlock`. If an exception skips that call, the lock stays taken forever. So always release in a `finally` block:

```java
private final Lock lock = new ReentrantLock();

public long tryNext() {
    if (lock.tryLock()) {
        try {
            ... // the critical section
        } finally {
            lock.unlock();      // runs on every exit, also on an exception
        }
    }
    return 0;    // the lock was taken: do not wait
}
```

### Recap: synchronizers

- A **semaphore** counts permits: `acquire` waits for one, `release` returns one, and `tryAcquire` never waits.
- A **fair semaphore** adds a line of waiting threads, and needs `notifyAll`.
- A **reader-writer lock** lets many readers or one writer in. Its entry rule decides who may starve.
- Explicit locks are released by hand, always in `finally`.

## Cancellation

A program must be able to stop its threads, for example when the user closes the application. How do you tell a thread to finish?

### Why not just kill it

Java has an old method, `Thread.stop()`, that kills a thread on the spot. Never use it. The thread may be in the middle of changing an object, say after `val++` and before the second `val++`. It dies there, its lock is released, and the object is left broken for everyone else.

The right approach is **cooperative**: you *ask* the thread to stop, and the thread itself finishes at a point where its objects are in order.

### Attempt: a flag

Take a producer that adds to a bounded queue in an endless loop. Give it a flag that means "please stop", and let the loop check it.

```java
volatile boolean stopRequested = false;

public void run() {
    while (!stopRequested)
        queue.add(produce());
}
```

The flag is `volatile`, so a change by another thread is seen. A plain field also works if every read and every write goes through a `synchronized` method, as in the practical session. A plain field that the loop reads directly does not: the thread may never see the change. This works as long as the producer keeps going around the loop. But follow what happens when the queue is full.

| Step | The producer | Main |
| --- | --- | --- |
| 1 | Calls `queue.add`. The queue is full, so it blocks in `wait()` | |
| 2 | Blocked | Sets `stopRequested = true` |
| 3 | Still blocked. Nothing reads the flag | Waits for the producer to finish |

A blocked thread runs no code, so it cannot check a flag. If no consumer ever removes an item, the producer never wakes up, and never stops.

### The solution: interrupt

The run-time environment has a mechanism built for this. Every thread has an **interrupted flag**, and one thread can set the flag of another with `t.interrupt()`. Two things make it better than a flag of your own:

- **A thread that runs** can check it: `Thread.currentThread().isInterrupted()`.
- **A thread that is blocked** in `wait`, `sleep`, or `join` is **woken up**: the blocking call throws `InterruptedException`.

So the request reaches the thread whether it is running or blocked. The loop checks the built-in flag:

```java
public void run() {
    while (!Thread.currentThread().isInterrupted())
        queue.add(produce());
}

tProducer.interrupt();     // in main: ask the producer to stop
```

Inside the queue, `wait()` may now throw. The method catches the exception, cleans up if needed, and **sets the flag again**:

```java
public synchronized void add(T obj) {
    try {
        while (lst.size() == capacity)
            wait();
        lst.add(obj);
        notifyAll();
    } catch (InterruptedException e) {
        ... // any cleanup
        Thread.currentThread().interrupt();    // pass the request on
    }
}
```

Why set it again? Because **throwing `InterruptedException` clears the flag**. The exception is the message, and once it is delivered the flag goes back to `false`. If `add` simply swallowed the exception, the loop in `run` would check `isInterrupted()`, see `false`, and go around again. Follow the whole chain:

| Step | What happens | The producer's flag |
| --- | --- | --- |
| 1 | The producer is blocked in `wait()` inside `add` | false |
| 2 | Main calls `tProducer.interrupt()` | true |
| 3 | `wait()` throws `InterruptedException` | false (cleared) |
| 4 | The `catch` in `add` calls `interrupt()` on its own thread | true |
| 5 | `add` returns. The loop in `run` checks the flag, and ends | true |

**Setting the flag again is one way to pass the request on. The other is to let the exception through.** A helper method that declares `throws InterruptedException` does not catch it at all, and the thread's own loop decides what to do. The practical session uses both: the helper throws the exception on, and the loop of the thread catches it and sets the flag.

```java
void doSomeWork() throws InterruptedException {      // the helper: let it through
    synchronized (this) { wait(); }
}

public void run() {                                  // the thread's own loop: set the flag
    while (!Thread.currentThread().isInterrupted()) {
        try { doSomeWork(); }
        catch (InterruptedException e) { Thread.currentThread().interrupt(); }
    }
}
```

What you must not do is catch the exception and do nothing.

One more case: the flag may be set **before** the thread reaches `wait`. Nothing is lost. A thread that calls `wait` or `sleep` with its flag already set gets the exception at once.

:::check id=chk-wl-interrupt
A thread is blocked in `sleep`. Another thread calls `interrupt()` on it, and the sleeping thread catches the `InterruptedException` in an empty `catch`. Right after the `catch`, its interrupted flag is

- [ ] true, because `interrupt()` was called
- [x] false, because throwing the exception cleared it
- [ ] undefined

To keep the request visible to the rest of the code, the `catch` must call `Thread.currentThread().interrupt()`.
:::

### Recap: cancellation

- Never kill a thread. Ask it to stop, and let it finish cleanly.
- A flag of your own fails when the thread is blocked.
- `interrupt()` sets a flag and also wakes a blocked thread with `InterruptedException`.
- The exception clears the flag. Catch it, and call `interrupt()` again to pass the request on, or let the exception through to the caller.

## Liveness

Until now the chapter was about **safety**: the object never reaches a wrong state. A program can be perfectly safe and still be useless, because its threads spend their time waiting. This part of the chapter is about that.

### Measuring a concurrent system

Four measures describe how well a system works.

- **Throughput:** how many operations finish per unit of time.
- **Latency:** how long one request takes, from the moment it arrives until it is done.
- **Efficiency:** the throughput or latency relative to the resources used, such as processors and memory.
- **Scalability:** how much the throughput or latency improves when resources are added.

A system can score badly on all of them even when its logic is efficient, because threads wait. In any system a thread waits for I/O and for the processor. In a concurrent system it also waits for a **lock** (blocked, or spinning on CAS) and for a **precondition** (in `wait`).

**Liveness** is the ability of a concurrent program to get its work done in reasonable time. When the waiting gets out of control, the program has a liveness problem. There are three classic ones.

:::definition id=def-liveness title="Deadlock, livelock, and starvation" source="materials/lectures/lecture-08-concurrency.pptx"

- **Deadlock (נעילה הדדית):** two or more threads are blocked forever, each waiting for something that only another one of them can provide. The usual fix is to make every thread acquire locks in the same global order.
- **Livelock:** the threads are not blocked, but they spend all their time reacting to each other, so none of them gets any work done.
- **Starvation (הרעבה):** a thread that is ready to run is passed over again and again, because other threads keep getting the resource first.
:::

The sections below take them one at a time: what it looks like, an example, and how to fix it.

### Deadlock

Two cars meet on a bridge that is one lane wide. Each is in the other's way, each waits for the other to move back, and neither does. Nobody is doing anything wrong, and nobody will ever move.

In a program: a group of threads is blocked, and the only threads that could release them are in the same group, blocked too. It comes in two kinds.

**Kind 1: waiting for each other's locks.** An `Even` object holds a number, and `swap` exchanges the values of two such objects. To be safe it needs both locks.

```java
public void swap(Even other) {
    synchronized (this) {
        synchronized (other) {
            int tmp = other.val; other.val = val; val = tmp;
        }
    }
}
```

Each lock is taken correctly. The trouble starts when two threads swap the same two objects in **opposite directions**. T1 calls `e1.swap(e2)`, and T2 calls `e2.swap(e1)`.

| Step | T1: `e1.swap(e2)` | T2: `e2.swap(e1)` |
| --- | --- | --- |
| 1 | Locks `e1` | |
| 2 | | Locks `e2` |
| 3 | Asks for `e2`. T2 holds it, so T1 is blocked | |
| 4 | | Asks for `e1`. T1 holds it, so T2 is blocked |

T1 holds `e1` and waits for `e2`. T2 holds `e2` and waits for `e1`. The waiting forms a **cycle**, and no thread in a cycle can ever continue. Note that the deadlock depends on timing. If T1 takes both locks before T2 starts, everything works. That makes deadlocks hard to find: the program may run correctly a thousand times.

There are four ways out.

1. **One lock for both objects** (protocol C). It is correct, but every access to either object now excludes access to the other.
2. **Lock the first, and only try the second.** If `tryAcquire` fails, release the first lock and start over. Nobody is blocked while holding a lock, so there is no deadlock. It risks livelock, as you will see.
3. **Avoid locks altogether,** for example with immutable objects.
4. **Resource ordering, the standard fix.** All threads take the locks in the same global order.

Why does ordering work? A deadlock needs a cycle: T1 holds A and wants B, while T2 holds B and wants A. If everyone must take A before B, then T2 cannot be holding B while asking for A. With a fixed order, a cycle is impossible.

To get an order between any two objects, use the identity number that Java gives every object, `System.identityHashCode`:

```java
public void swap(Even other) {
    Even first  = System.identityHashCode(this) < System.identityHashCode(other) ? this : other;
    Even second = (first == this) ? other : this;
    synchronized (first) {
        synchronized (second) {
            int tmp = other.val; other.val = val; val = tmp;
        }
    }
}
```

Now `e1.swap(e2)` and `e2.swap(e1)` both lock the same object first. Whichever thread arrives second waits **while holding nothing**, the first one finishes, and then the second one runs.

**The same deadlock can hide inside a call.** No nested `synchronized` blocks are needed. A `synchronized` method that calls a `synchronized` method of another object also takes two locks, one inside the other:

```java
class Paint {
    public synchronized void mix(Paint other) {   // locks this
        other.match();                             // locks other
    }
    public synchronized void match() { ... }
}
```

`red.mix(blue)` in one thread and `blue.mix(red)` in another is the `swap` deadlock again.

**Kind 2: waiting for each other's preconditions.** Here no thread waits for a lock. Each thread is in `wait()`, waiting for a condition that only another waiting thread could make true.

Take a home water purifier with two tanks, one for dirty water and one for clean water. A **consumer** thread pours dirty water into the dirty tank, and takes clean water from the clean tank. A **purifier** thread takes dirty water, cleans it, and puts it into the clean tank. Each tank is a bounded queue.

Suppose both tanks are full, the consumer is trying to pour, and the purifier is trying to put. The consumer waits for room in the dirty tank, which only the purifier can make. The purifier waits for room in the clean tank, which only the consumer can make. Each waits for the other, forever. One fix is to break the symmetry: an extra thread wakes up now and then, detects that state, and spills some water from one tank.

### Livelock

Two people meet in a narrow corridor. Both step to the same side. Both step back to the other side. Both step again. They are polite, they are moving all the time, and neither gets past.

In a program: the threads are **not blocked**. They run, they execute code, and yet none of them makes progress, because each keeps reacting to the other.

The second way out of the `swap` deadlock produces it. Each thread locks the first object, tries the second, and backs off if it fails:

| Step | T1 | T2 |
| --- | --- | --- |
| 1 | Takes `e1` | Takes `e2` |
| 2 | Tries `e2`: taken | Tries `e1`: taken |
| 3 | Releases `e1` | Releases `e2` |
| 4 | Back to step 1 | Back to step 1 |

If the two threads keep the same rhythm, this repeats forever. Livelock happens when the threads run **symmetric code** and the schedule keeps repeating. The fix is to break the symmetry with randomness: each thread sleeps for a random time before it tries again, so sooner or later one of them gets both locks.

**A livelock with no locks to retry.** The practical session tells it as a story. Bob and Alice are both hungry, and share one fork. Whoever holds the fork first looks at the other: "you are still hungry, you eat first", and hands it over. Bob gives it to Alice, Alice gives it back to Bob, and so on. The fork moves all the time, and nobody eats. The cause is the same symmetry: both follow the rule "the other one first". It ends when the rule stops being symmetric, for example if Bob gives way at most once.

### Starvation

A crowd stands at a counter with no line. Whenever the clerk is free, whoever pushes hardest is served. A quiet person at the back is ready the whole time, and may never be served.

In a program: the system as a whole makes progress, but one thread does not. It is ready to run, and it always loses. Another thread always gets the lock first, or is always the one that `notify` wakes. Java's `synchronized` and `wait`/`notify` make no promise about order, so this can happen.

- **A greedy thread:** one thread holds a shared resource for a long time, or takes it again and again. With 100 threads that all loop on one `synchronized` method, some may never get in.
- **Priority scheduling:** a low-priority thread keeps losing to high-priority ones.
- **A one-sided policy:** the readers-first reader-writer lock starves writers.

The fix is a **fair** mechanism, one that serves threads in order of arrival, such as the fair semaphore or `new ReentrantLock(true)`.

### The three side by side

| | Deadlock | Livelock | Starvation |
| --- | --- | --- | --- |
| The stuck threads are | Blocked | Running | Ready, but passed over |
| Who is stuck | A whole group, forever | A whole group | Some threads; the others work |
| The cause | A cycle of waiting | Symmetric retreat and retry | No fairness |
| The usual fix | One global lock order | A random pause | A fair lock or semaphore |

:::check id=chk-wl-which
Two threads each hold one lock. Each tries the other lock with `tryAcquire`, fails, releases its own lock, and repeats, again and again. Both use the processor the whole time. This is

- [ ] a deadlock, because neither finishes
- [x] a livelock, because both run and neither makes progress
- [ ] starvation, because one thread is passed over

No thread is blocked, so it is not a deadlock. Both are stuck, not just one, so it is not starvation.
:::

## The dining philosophers

One classic story shows all three problems, each fix leading to the next problem. Five philosophers sit around a table. Between each pair of neighbors lies one fork, so there are five forks. A philosopher thinks for a while, then eats, and eating needs **both** forks next to the plate. Each philosopher is a thread, and each fork is a shared object.

```java
public void run() {
    while (!Thread.currentThread().isInterrupted()) {
        think();
        synchronized (left) {
            synchronized (right) {
                eat();
            }
        }
    }
}
```

**Problem 1: deadlock.** Suppose all five get hungry at the same moment. Each picks up the left fork. Now every fork is taken, and each philosopher waits for the right fork, which the neighbor holds as *their* left fork. It is the `swap` cycle, with five threads instead of two.

**Fix: resource ordering.** Number the forks, and let every philosopher pick up the **lower-numbered** fork first.

```java
Fork first  = System.identityHashCode(left) < System.identityHashCode(right) ? left : right;
Fork second = (first == left) ? right : left;
synchronized (first) {
    synchronized (second) {
        eat();
    }
}
```

Why does it help? Four philosophers still take their left fork first. But for the one who sits between the highest fork and the lowest fork, the lower one is on the right. That philosopher reaches for the same fork as a neighbor, and one of the two waits **empty-handed**. So at least one fork stays free, somebody can always eat, and the cycle cannot close.

**Problem 2: starvation.** There is no deadlock now, but nothing promises every philosopher a turn. One of them may lose the race for a fork to a neighbor again and again.

**Fix: fairness.** Make each fork a `FairSemaphore(1)`, so a fork goes to whoever asked for it first.

```java
first.sem.acquire();
second.sem.acquire();
eat();
second.sem.release();
first.sem.release();
```

**Another fix for the deadlock: give up instead of waiting.** Go back to the original order, left then right. Take the left fork, only *try* the right one, and put the left fork back if the right one is taken.

```java
left.sem.acquire();
if (right.sem.tryAcquire()) {
    eat();
    right.sem.release();
}
left.sem.release();
```

Nobody holds a fork while blocked on another one, so there is no deadlock.

**Problem 3: livelock.** Now all five may take the left fork, fail on the right one, put the left one back, and do it all again, in step, forever. Everyone is busy, and nobody eats.

**Fix: randomness.** A random pause breaks the rhythm.

```java
left.sem.acquire();
Thread.sleep(random.nextInt(1000));    // a random pause
if (right.sem.tryAcquire()) { ... }
```

| Version | Deadlock | Starvation | Livelock |
| --- | --- | --- | --- |
| Left, then right, with `synchronized` | Possible | Possible | No |
| Lower-numbered fork first | No | Possible | No |
| Lower-numbered first, forks are fair semaphores | No | No | No |
| Left, try right, put back | No | Possible | Possible |
| The same with a random pause | No | Possible | Very unlikely |

## How to tell the three failures apart

Given a piece of concurrent code, you can decide which failures are possible by asking a few questions in order.

1. **Can a thread become blocked while it holds a lock, waiting for a second lock?** If not, a deadlock of the first kind is impossible. Code that only spins on CAS never blocks at all, so by definition it cannot deadlock.
2. **Are several locks always taken in one fixed order?** Then there is no cycle, and no deadlock.
3. **Can every thread be in `wait()` at the same time, each waiting for a change that only another waiting thread makes?** That is a deadlock of the second kind.
4. **Does a thread retreat and retry in a loop** (`tryAcquire`, release, again)? Then it runs without being blocked. If all the threads can do that in step, it is a livelock. A loop that retries `tryAcquire` until it succeeds is also busy waiting, and wastes the processor.
5. **Is the mechanism fair?** `synchronized`, `notify`, and a plain semaphore are not, so starvation is possible. A fair lock or a fair semaphore removes it.

Two small rules complete the list. A stuck thread that **runs** is never in a deadlock. And `wait` or `notify` outside `synchronized` on the same object is simply an error.

## What we learned

**Synchronizers.** On top of the waiting pattern: the semaphore (a number of permits, and `tryAcquire` that never waits), the fair semaphore (a line of waiting threads, so it needs `notifyAll`), and the reader-writer lock (many readers or one writer, with a policy you choose). Java has them ready, and explicit locks are released in `finally`.

**Cancellation.** Ask, do not kill. `interrupt()` sets a flag and wakes a blocked thread with `InterruptedException`. The exception clears the flag, so set it again.

**Liveness.** Deadlock is a cycle of blocked threads, fixed by a global lock order. Livelock is running without progress, fixed by randomness. Starvation is one thread that is always passed over, fixed by fairness.

| I need to... | Use |
| --- | --- |
| Let N threads in at once | A semaphore with N permits |
| Take a lock only if it is free | `tryAcquire` or `tryLock` |
| Serve threads in order of arrival | A fair semaphore or a fair lock |
| Let many read, or one write | A reader-writer lock |
| Release an explicit lock safely | `unlock` in a `finally` block |
| Stop a thread | `interrupt()`, and a loop that checks `isInterrupted()` |
| Prevent deadlock | Take locks in one global order |
| Break a livelock | A random pause before trying again |

- **Next:** [Communication between processes](topic:networking) moves from threads inside one process to communication between processes.

## Practice

:::problem id=prac-wait-semaphore title="A warehouse gate with five loading docks" source="materials/notes/lecture-notes.pdf" kind=exercise solution_origin=derived
A warehouse has 5 loading docks. Every truck is a thread, and all of them share one `DockGate`.

- **A semaphore:** this class is a semaphore with 5 permits. `enter` takes a permit, and `leave` gives it back.
- **A truck** calls `enter`, unloads at a dock for a long time, and then calls `leave`.

```java
class DockGate {
    private final int docks;     // how many docks exist
    private int free;            // how many docks are empty now

    DockGate(int docks) { this.docks = docks; this.free = docks; }

    // waits while every dock is taken
    public synchronized void enter() throws InterruptedException {
        while (free == 0)
            wait();
        free--;
    }

    public synchronized void leave() {
        if (free < docks)
            free++;
        notify();
    }

    // takes a dock only if one is empty right now
    public synchronized boolean tryEnter() {
        if (free == 0) return false;
        free--;
        return true;
    }
}

DockGate gate = new DockGate(5);
```

:::check id=prac-wait-semaphore-q1
Seven trucks call `gate.enter()`, one after another: {{=five get a dock, and two wait|all seven get a dock|one gets a dock, and six wait}}.

Then an eighth truck calls `gate.tryEnter()`: it {{=returns false at once|waits with the other two|returns true}}.

Then one truck calls `gate.leave()`. After the truck that was woken gets its dock, `free` is {{=0|1|2}}.

- **`free` starts at 5,** so five calls pass the `while` and take a dock each. The sixth and the seventh find `free == 0` and wait.
- **`tryEnter` never waits.** With `free == 0` it returns `false`.
- **`leave`** raises `free` to 1 and calls `notify`, which wakes one waiting truck. That truck checks again, finds `free == 1`, and takes the dock, so `free` is 0 again. The other truck keeps waiting.
:::

:::check id=prac-wait-semaphore-q2
Which of these are true about `DockGate`?

- [ ] While a truck unloads, between its `enter` and its `leave`, it holds the gate's lock, so no other truck can call `enter`
- [x] `new DockGate(1)` works as a lock: `enter` locks, and `leave` unlocks
- [ ] The truck that has waited the longest always gets the next empty dock
- [x] A truck may call `enter` in one method and `leave` in another method, which a `synchronized` block cannot do
- [x] If `leave` is called when all 5 docks are empty, `free` stays 5

- **The lock is held only inside each call.** `enter` returns and releases the gate's lock. What the truck keeps is a permit, not the lock.
- **One permit** lets one thread in at a time, which is mutual exclusion.
- **No fairness:** `notify` wakes some waiting thread, not necessarily the one that waited the longest.
- **Free placement:** `enter` and `leave` are ordinary method calls, so they may sit anywhere in the code. A `synchronized` block must release its lock where the block ends.
- **`if (free < docks)`** keeps `free` from passing the number of docks.
:::
:::

:::problem id=prac-wait-fair-line title="A barber shop that serves in order" source="materials/notes/lecture-notes.pdf" kind=exercise solution_origin=derived
A barber shop has 1 chair. Every customer is a thread, and all of them share one `FairChair`.

- **A fair semaphore with one permit:** a customer sits only when the chair is free **and** the customer is first in line.
- **`sit`** joins the line and waits. **`getUp`** frees the chair.

```java
class FairChair {
    private boolean taken = false;
    private final List<Thread> line = new LinkedList<>();

    public synchronized void sit() throws InterruptedException {
        line.add(Thread.currentThread());
        while (taken || line.get(0) != Thread.currentThread())
            wait();
        line.remove(0);
        taken = true;
    }

    public synchronized void getUp() {
        taken = false;
        notifyAll();
    }
}
```

:::check id=prac-wait-fair-line-q1
Customer A sits in the chair. Then B calls `sit`, then C, then D, and all three wait. The line is B, C, D. Now A calls `getUp`.

`notifyAll` wakes {{=B, C and D|only B|only D}}. The customer that sits next is {{=B|C|whichever gets the lock first}}.

C and D {{=check, see that they are not first, and wait again|leave the line|sit as soon as B gets up, in any order}}.

- **Everyone is woken, and everyone checks.** The condition of each customer is different: "am I first in line?".
- **Only B is first,** so only B passes the `while`, whatever order the three get the lock in.
- **The order of arrival is kept:** after B comes C, and then D.
:::

:::check id=prac-wait-fair-line-q2
A programmer changes `getUp` to call `notify()` instead of `notifyAll()`. With the line B, C, D, customer A gets up, and `notify()` happens to wake C. What happens?

- [ ] C sits, and the order of the line is broken
- [x] C sees that it is not first and waits again, and B is never woken, so the chair stays empty
- [ ] C wakes B before it goes back to waiting
- [ ] Nothing changes, because `notify` always wakes the first in line

- **C cannot sit:** `line.get(0)` is B, so C's condition is false.
- **The one notification was spent on C.** B, the only customer who could sit, is still asleep. Nobody else will call `getUp`, because the chair is empty.
- **`notify` is enough only when every waiting thread waits for the same condition.** Here each one waits for its own place in the line.
:::
:::

:::problem id=prac-wait-readers-writers title="A departures board: many displays, one updater" source="materials/notes/lecture-notes.pdf" kind=exercise solution_origin=derived
An airport keeps its departures board in memory.

- **Display threads** read the board: `startView()`, read, `endView()`.
- **Updater threads** change a flight's gate: `startEdit()`, change, `endEdit()`.
- **A reader-writer lock:** `BoardLock` lets many displays read together, or one updater change the board alone. The displays are the readers, and the updaters are the writers.

```java
class BoardLock {
    private int viewers = 0;             // displays that read the board now
    private boolean editing = false;     // true while an updater changes the board

    public synchronized void startView() throws InterruptedException {
        while (!mayView()) wait();
        viewers++;
    }
    public synchronized void endView() { viewers--; notifyAll(); }

    public synchronized void startEdit() throws InterruptedException {
        while (!mayEdit()) wait();
        editing = true;
    }
    public synchronized void endEdit() { editing = false; notifyAll(); }

    private boolean mayView() { return !editing; }
    private boolean mayEdit() { return !editing && viewers == 0; }
}
```

:::check id=prac-wait-readers-writers-q1
Two displays are reading, so `viewers` is 2. A third display calls `startView` and {{=gets in|waits}}. An updater calls `startEdit` and {{=waits|gets in}}.

Later the board is free, and updater U1 gets in, so `editing` is `true`. Updater U2 calls `startEdit` and {{=waits|gets in}}. A display calls `startView` and {{=waits|gets in}}.

- **`mayView` asks only for no updater inside,** so any number of displays may read together.
- **`mayEdit` asks for an empty board:** no updater and no display inside.
- **While an updater is inside,** `editing` is `true`, so both `mayView` and `mayEdit` are false.
:::

:::check id=prac-wait-readers-writers-q2
The airport has 40 displays. Each one reads the board again and again, so at every moment at least one display is between `startView` and `endView`. An updater calls `startEdit`. What happens to it?

- [ ] It gets in as soon as the displays that were inside when it arrived leave, because new displays wait for it
- [ ] The displays and the updater block each other, and no thread makes progress: a deadlock
- [x] It may wait forever while the displays keep working: starvation
- [ ] The displays and the updater keep giving way to each other, and no thread makes progress: a livelock

- **`mayEdit` is never true** while `viewers` is never 0. `mayView` does not look at a waiting updater, so new displays keep getting in.
- **It is starvation, not deadlock or livelock:** the displays make progress all the time. Only the updater is passed over, again and again.
:::
:::

:::problem id=ps8-interrupt title="Stopping a backup worker" source="materials/sessions/ps-08.pptx" kind=exercise solution_origin=derived
A `BackupWorker` copies the changed files, sleeps for 10 minutes, and repeats. The main thread wants it to finish.

- **The flag:** `requestStop` sets the field `shouldStop`.

```java
class BackupWorker implements Runnable {
    private volatile boolean shouldStop = false;

    public void requestStop() { shouldStop = true; }

    public void run() {
        while (!shouldStop) {
            copyChangedFiles();               // takes a few seconds
            try {
                Thread.sleep(600_000);        // 10 minutes
            } catch (InterruptedException e) {
                // empty
            }
        }
        System.out.println("backup worker finished");
    }

    private void copyChangedFiles() { /* copies files */ }
}

// in main:
BackupWorker worker = new BackupWorker();
Thread t = new Thread(worker);
t.start();
```

:::check id=ps8-interrupt-q1
The worker started its 10-minute `sleep` one minute ago. Now main calls only `worker.requestStop()`. When does the worker print `backup worker finished`?

- [ ] At once, because `sleep` returns when a `volatile` field changes
- [ ] At once, because `sleep` throws `InterruptedException` when the flag changes
- [x] About 9 minutes later, because nothing reads `shouldStop` until `sleep` returns
- [ ] Never, because a sleeping thread cannot see a change made by another thread

- **Setting a field wakes nobody.** `sleep` does not know about `shouldStop`.
- **The loop is not running** while the worker is inside `sleep`, so nothing reads the flag.
- **After the 10 minutes end,** `sleep` returns, the `while` reads `shouldStop`, and the worker finishes.
:::

:::check id=ps8-interrupt-q2
Now main calls `t.interrupt()` instead, while the worker is inside `sleep`.

`interrupt` sets the thread's {{=interrupted flag|shouldStop field|lock}}. The `sleep` call then {{=throws InterruptedException at once|returns normally after the 10 minutes|ends the thread on the spot}}. After the exception is caught, the thread's interrupted flag is {{=cleared|still set}}.

- **`interrupt` wakes a thread** that is blocked in `sleep`, `wait` or `join`: that call throws `InterruptedException`.
- **The flag is cleared** when the exception is thrown. Code that still needs the flag must set it again with `Thread.currentThread().interrupt()`.
- **Here the `catch` is empty and the loop reads only `shouldStop`,** so after the interrupt alone the worker copies the files once more and goes back to sleep.
:::

:::

:::problem id=ps7-liveness-names title="Names for liveness failures" source="materials/sessions/ps-07.pptx" kind=exercise solution_origin=source
Name each of these liveness failures.

- **(1)** Two threads each hold one lock, and each waits for the lock the other holds.
- **(2)** A low-priority thread never gets the lock, because a high-priority thread keeps taking it first.
- **(3)** Two threads each take one lock, see that the other lock is taken, release their own, and try again, forever.

:::check id=ps7-liveness-names-q1
(1) is {{=deadlock|livelock|starvation}}. (2) is {{=starvation|deadlock|a data race}}. (3) is {{=livelock|deadlock|mutual exclusion}}.

- **(1) is deadlock:** both threads are blocked, each waiting for a lock the other holds.
- **(2) is starvation:** the thread is ready to run, but it is passed over indefinitely.
- **(3) is livelock:** the threads are not blocked; they keep running, but make no progress.
:::

:::check id=ps7-liveness-names-q2
Which repairs are the right ones?

- [x] A total order on the locks breaks the cycle in (1)
- [ ] Stopping the threads repairs (3), because those threads are blocked
- [x] Fair locks, and holding the resource only for a short time, repair (2)
- [ ] Priority scheduling is the repair for (2)

- **Deadlock (1):** if every thread takes the locks in the same order, no cycle of waiting can form.
- **Starvation (2):** fair locks, and holding the resource only briefly, give every thread its turn. Priority scheduling is not the fix; it is what caused the starvation here.
- **Livelock (3):** the threads are running, not blocked, so stopping them is not a repair. Waiting a random time before retrying (backing off), or a lock order, lets one of them finish.
:::

:::

:::problem id=prac-wait-lock-order title="Two transfers between two accounts" source="materials/notes/lecture-notes.pdf" kind=exercise solution_origin=derived
A bank moves money between `Account` objects. A transfer changes two accounts, so it takes both locks.

- **`id`** is a different number for every account.
- **Version 1** locks the source account first.
- **Version 2** locks the account with the smaller `id` first.

```java
class Account {
    final int id;
    private int balance;

    Account(int id, int balance) { this.id = id; this.balance = balance; }

    // version 1
    public void transferTo(Account to, int sum) {
        synchronized (this) {
            synchronized (to) {
                balance -= sum;
                to.balance += sum;
            }
        }
    }

    // version 2
    public void transferOrdered(Account to, int sum) {
        Account first  = (id < to.id) ? this : to;
        Account second = (first == this) ? to : this;
        synchronized (first) {
            synchronized (second) {
                balance -= sum;
                to.balance += sum;
            }
        }
    }
}

Account a = new Account(1, 500), b = new Account(2, 500);
// T1 runs:  a.transferTo(b, 100);
// T2 runs:  b.transferTo(a, 30);
```

:::check id=prac-wait-lock-order-q1
T1 and T2 start together, with version 1. T1 locks `a`, and at the same moment T2 locks `b`.

T1 now asks for {{=b, and is blocked|a, and is blocked|b, and gets it}}. T2 asks for {{=a, and is blocked|b, and is blocked|a, and gets it}}.

This is a {{=deadlock|livelock|starvation}}, because {{=each thread is blocked on a lock the other holds|both threads keep running without progress|only one of the threads is stuck}}.

- **A cycle of waiting:** T1 holds `a` and wants `b`, and T2 holds `b` and wants `a`.
- **Both threads are blocked,** so neither will ever release the lock that the other needs.
- **It depends on timing:** if T1 gets both locks before T2 starts, the run ends normally.
:::

:::check id=prac-wait-lock-order-q2
Now both threads call version 2: T1 runs `a.transferOrdered(b, 100)`, and T2 runs `b.transferOrdered(a, 30)`. Which of these are true?

- [x] Both threads lock `a` first
- [ ] T2 locks `b` first, because `b` is the source of its transfer
- [x] The thread that loses the race for `a` waits while it holds no lock
- [x] A deadlock is no longer possible
- [ ] The two transfers can now run at the same time

- **One global order:** `a.id` is 1 and `b.id` is 2, so `first` is `a` in both calls, whoever the source is.
- **The loser holds nothing,** so the winner gets `b` too, finishes, and releases both.
- **No cycle can form** when every thread takes the locks in the same order.
- **The transfers still exclude each other:** both need both locks. The order prevents the deadlock, not the waiting.
:::
:::

:::problem id=prac-wait-try-retreat title="Two robots and two tools" source="materials/notes/lecture-notes.pdf" kind=exercise solution_origin=derived
Two robot threads share a drill and a clamp. A job needs both tools.

- **`Tool`** is a semaphore with one permit: `take` waits for the tool, `tryTake` never waits, and `giveBack` returns it.
- **Robot R1** takes the drill first, and then tries the clamp.
- **Robot R2** takes the clamp first, and then tries the drill.
- A robot that fails to get its second tool gives the first one back, and starts again.

```java
class Tool {
    private boolean taken = false;

    public synchronized void take() throws InterruptedException {
        while (taken) wait();
        taken = true;
    }
    public synchronized boolean tryTake() {
        if (taken) return false;
        taken = true;
        return true;
    }
    public synchronized void giveBack() { taken = false; notifyAll(); }
}

Tool drill = new Tool(), clamp = new Tool();

// R1 runs:
while (true) {
    drill.take();
    if (clamp.tryTake()) { doJob(); clamp.giveBack(); }
    drill.giveBack();
}

// R2 runs the same loop with the two tools swapped:
// clamp.take(), then drill.tryTake().
```

:::check id=prac-wait-try-retreat-q1
Can R1 and R2 reach a deadlock?

- [ ] Yes: R1 holds the drill and is blocked on the clamp, and R2 holds the clamp and is blocked on the drill
- [x] No: a robot is never blocked while it holds a tool, because the second tool is only tried
- [ ] No: the robots take the tools in the same order
- [ ] Yes: `giveBack` can be lost when nobody is waiting

- **`tryTake` returns at once.** A robot that holds one tool never waits for the other.
- **`take` can block,** but only when the robot holds nothing.
- **The orders are opposite,** which is exactly what would cause a deadlock if the second call were `take`.
:::

:::check id=prac-wait-try-retreat-q2
The two robots run in the same rhythm. Again and again, R1 takes the drill, R2 takes the clamp, both fail on the second tool, and both give their tool back.

The robots are {{=running|blocked}}, and the number of jobs done is {{=not growing|growing slowly}}. This is a {{=livelock|deadlock|starvation}}.

A good repair is {{=a random pause before trying again|a longer fixed pause for both robots|killing one of the robots}}.

- **Running without progress** is the mark of a livelock. In a deadlock the threads would be blocked.
- **The cause is symmetry:** both robots do the same steps at the same times.
- **A random pause** breaks the rhythm, so one robot gets both tools. A fixed pause keeps them in step.
- **Another repair:** both robots take the tools in the same order, with `take` for both.
:::
:::

:::problem id=exam-18b-q2 title="Two stacks in deadlock" source="materials/exams/exam-2018-b.pdf" kind=exam solution_origin=derived
A bounded stack is written without `synchronized`. A `push` on a full stack, or a `pop` on an empty stack, must block the thread until the call can go on.

- **Not allowed:** `synchronized`, so also `wait` and `notify`, and Java's ready-made lock and semaphore classes. A thread that waits for room or for a value must not busy wait.
- **The lock:** the field `isFree`. `isFree.compareAndSet(true, false)` is atomic. If `isFree` is true, it sets it to false and returns true. Otherwise it changes nothing and returns false.
- **A given helper:** `sleepIfNotInterrupted()` is atomic. If the thread's interrupted flag is false, the thread sleeps with no time limit, until another thread calls `interrupt()` on it. If the flag is true, it sets the flag to false and does not sleep.
- **The numbers (1) to (4)** mark lines that the questions ask about.

```java
interface Stack<T> {
    void push(T data);
    T pop();
}

class Link<T> {
    public Link<T> next;
    public T data;
    public Link(Link<T> next, T data) { this.next = next; this.data = data; }
}

class LinkedStack<T> implements Stack<T> {
    private volatile Link<T> head = null;
    private volatile int size = 0;
    private final int capacity;
    private AtomicBoolean isFree = new AtomicBoolean(true);
    private List<Thread> waitingThreads = new ArrayList<Thread>();

    LinkedStack(int capacity) { this.capacity = capacity; }

    public void push(T data) {
        while (!isFree.compareAndSet(true, false));              // take the lock
        while (size == capacity) {                               // the stack is full
            try {
                waitingThreads.add(Thread.currentThread());
                isFree.set(true);                                // (1)
                Thread.currentThread().sleepIfNotInterrupted();  // (2)
            } catch (InterruptedException e) { }
            while (!isFree.compareAndSet(true, false));          // (3)
        }
        head = new Link<>(head, data);
        size++;
        for (Thread t : waitingThreads)                          // (4)
            t.interrupt();
        waitingThreads.clear();
        isFree.set(true);                                        // release the lock
    }

    // pop() is built the same way: it waits while size == 0,
    // removes the head, runs the same loop (4), and releases the lock.
}

Stack<Integer> S1 = new LinkedStack<>(2), S2 = new LinkedStack<>(2);

// T1 runs:   while (true) S2.push(S1.pop());     moves a value from S1 to S2
// T2 runs:   while (true) S1.push(S2.pop());     moves a value from S2 to S1
// No other thread uses S1 or S2.
```

:::check id=exam-18b-q2-q1
This code builds the `wait` and `notifyAll` pattern by hand.

Lines (1) and (2) together do the job of {{=wait()|notifyAll()|interrupt()}}: the thread {{=releases the lock and becomes blocked|keeps the lock and spins|releases the lock and spins}}.

Line (3) {{=takes the lock again before the condition is checked again|wakes the other waiting threads|checks whether the stack is full}}.

The loop at (4) does the job of {{=notifyAll()|wait()|notify()}}.

- **Waiting:** the thread adds itself to `waitingThreads`, releases `isFree`, and sleeps. Then it takes the lock back and the `while (size == capacity)` checks the condition again.
- **Waking:** after the change, still under the lock, the thread interrupts every waiting thread, which ends their sleep.
- **Why `sleepIfNotInterrupted` is atomic:** another thread may call `interrupt()` right after line (1). The helper then sees the flag and does not go to sleep, so the wake-up is not lost.
:::

:::check id=exam-18b-q2-q2
`T1` and `T2` start together. From which starting state do they reach a deadlock?

- [ ] `S1` holds 1 value and `S2` is empty
- [ ] Both stacks are full, with 2 values each
- [x] Both stacks are empty
- [ ] `S1` is full, with 2 values, and `S2` is empty

- **Both empty:** `T1` sleeps inside `S1.pop()`, and `T2` sleeps inside `S2.pop()`. Only a `push` can wake each of them, and both threads that could push are asleep.
- **Any state with a value:** each thread pops before it pushes. A thread that finds a value pops it, which makes room, and then pushes it to the other stack, which wakes the other thread. The values keep moving around.
- **Both full is not a deadlock here,** because the first action of each thread is a `pop`, and a `pop` on a full stack goes on at once.
:::

:::
