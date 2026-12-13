---
id: waiting-and-liveness
title: Waiting and liveness
blurb: "wait and notify, semaphores, the reader-writer lock, cancellation, and livelock, starvation, and deadlock."
sources:
  - "materials/notes/lecture-notes.docx.pdf"
  - "materials/lectures/Chapter 7 - Back to Java.pptx"
  - "materials/lectures/Chapter 8 - Concurrency.pptx"
  - "materials/sessions/SPL_PS5.pptx"
  - "materials/sessions/SPL_PS7.pptx"
  - "materials/sessions/spl_ps5_dolav (1).pptx"
  - "materials/sessions/spl_ps7_dolav.pptx"
  - "materials/sessions/SPL_PS8.pptx"
  - "materials/exams/16-b.pdf"
  - "materials/exams/16-b-solution.pdf"
  - "materials/exams/18-b.pdf"
  - "materials/exams/18-b-solution.pdf"
  - "materials/exams/24-b.pdf"
  - "materials/exams/24-b-solution.pdf"
---

Operations in a program can fail, for example because their precondition does not hold yet. In a concurrent program it is often worth waiting until another thread makes the precondition true. This chapter shows how to wait correctly, and what happens when threads wait for each other forever.

- **Waiting:** handling a failed operation, busy waiting, and the `wait` and `notify` mechanism.
- **Synchronizers built on waiting:** the semaphore, the fair semaphore, and the reader-writer lock.
- **Cancellation and liveness:** how to tell a thread to stop, how to measure a concurrent system, and the scenarios of livelock, starvation, and deadlock.

## When an operation fails

An operation may fail, for example because its precondition does not hold. A program can react in four ways, in its `catch` block:

- **stop the program** (`System.exit`),
- **carry on as if nothing happened** (an empty `catch`),
- **pass the problem up** to whoever called it (do not catch, or throw again),
- **try again.**

This chapter is about the last one. In a serial program, trying again is pointless, because nothing else will change the state. In a concurrent program it makes sense: another thread may make the precondition true.

### Exceptions in Java

When something goes wrong at run time, a Java method throws an exception. The compiler treats the kinds of exception differently.

:::definition id=def-exception title="How Java classifies exceptions" source="materials/lectures/Chapter 7 - Back to Java.pptx"

- **Checked exceptions:** these inherit from `java.lang.Exception` but not from `RuntimeException`. They stand for failures a correct program should still expect, such as a missing file. The compiler requires the method to catch each one with `try-catch` or to declare it with `throws`.
- **Unchecked exceptions:** these inherit from `RuntimeException`. They stand for bugs in the program, such as `NullPointerException` and `IndexOutOfBoundsException`. A method may leave them undeclared.
- **Errors:** these inherit from `java.lang.Error`. They stand for severe failures of the JVM, such as `OutOfMemoryError`. Ordinary application code leaves them uncaught.
:::


- **Propagation:** a thrown exception travels up the call stack, method by method, until it finds a matching `catch`. If no method catches it, not even `main`, the JVM ends the program and prints the exception.
- **`finally`:** this block runs whenever control leaves the `try` block: when the block finished normally, when an exception was thrown, and also on `return`, `break` or `continue`.
- **`try-with-resources`:** this form closes every resource that implements `AutoCloseable`, on every exit from the block, so you do not have to write the `finally` yourself.
- **Why not just `finally`:** closing a resource can throw an exception of its own, so a hand-written `finally` needs another `try/catch` inside it.
- **Suppressed exceptions:** if the block throws, and then `close` throws too, the second exception is **suppressed**. The first one propagates, with the second attached to it (`getSuppressed()`). If only `close` throws, its exception simply propagates.

```java
try (BufferedReader in = new BufferedReader(new FileReader("grades.txt"))) {
    System.out.println(in.readLine());
}   // in.close() runs here, on every exit
```

**Creating your own exception** is extending a class: `extends Exception` makes it checked, and `extends RuntimeException` makes it unchecked.

:::check id=chk-checked
A method calls an API that throws `java.io.FileNotFoundException`, a checked exception. What does the compiler require?

- [ ] Nothing, because only `Error` is mandatory
- [x] A `try/catch` for this exception, or a `throws` clause
- [ ] A `finally` block and no `catch`

Checked exceptions are part of the method's type. Unchecked exceptions and `Error` stay outside that type.
:::


### The running example: a bounded queue

One thread adds to a queue of limited size, and another removes from it. In a serial program, a full or empty queue is simply an error.

```java
public void add(T obj) {
    if (lst.size() == capacity)
        throw new Exception("full queue");
    lst.add(obj);
}
```

With threads, a full queue is usually temporary: the remover will soon make room. So instead of failing, `add` should **wait** until there is room. How?

## Trying again: busy waiting

**First attempt: spin in a loop. Do not do this.**

```java
public synchronized void add(T obj) {
    while (lst.size() == capacity);    // spin until there is room
    lst.add(obj);
}
```

- **It can never succeed.** The spinning thread holds the queue's lock the whole time, so the remover can never get in to make room.
- **It burns the processor** while waiting.

**Second attempt: spin, but sleep between checks.**

```java
public synchronized void add(T obj) {
    while (lst.size() == capacity)
        Thread.sleep(1000);
    lst.add(obj);
}
```

- **Still holds the lock while sleeping,** so still nobody can make room.
- **No reason to believe** the condition will hold after exactly one second.

Both attempts are forms of a **guarded method** (שיטה מוגנת): the thread does not run its action until a condition holds. Away from a lock they have their uses.

- **Busy waiting (spinning)** reacts with no delay, but burns the processor. It fits only when the wait is expected to be very short, as in the CAS spin lock of [Synchronization](topic:synchronization).
- **Sleep and check** wastes less processor time, but adds up to one sleep of delay before the thread notices the change.

What is needed is a way to say: "block me, **release the lock** while I am blocked, and wake me when someone changes this object."

## wait and notify

The run-time environment provides exactly that, through two operations on an object `O`.

- **`wait`:** the current thread moves to Blocked, waiting for a change in `O`, and releases its lock on `O` meanwhile.
- **`notify`:** a thread waiting on `O` becomes Runnable again. Its first action is to take the lock on `O` back.

To support this, every object has a **monitor**: its lock, plus a list of the threads waiting on it. In Java, every `Object` has these three methods, and all three may be called only inside `synchronized` on that object:

| Method | What it does |
| --- | --- |
| `o.wait()` | Release `o`'s lock and block until someone notifies `o` |
| `o.notify()` | Wake **one** waiting thread, chosen at random |
| `o.notifyAll()` | Wake **all** the waiting threads |

The rule of use: **call `wait` whenever the precondition does not hold, and `notifyAll` after every change.**

### The bounded queue with wait and notify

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

Follow it on an empty queue.

1. **T2 calls `remove()`.** The queue is empty, so it calls `wait()`, which releases the lock and blocks T2.
2. **T1 calls `add(1)`.** The lock is free, so T1 gets in, adds 1, and calls `notifyAll()`.
3. **T2 wakes up,** takes the lock back, checks the `while` again, finds 1, and removes it.

### On which object to wait

`wait` and `notifyAll` are called on the same object whose lock protects the condition. That gives one version for each lock protocol from [Synchronization](topic:synchronization).

- **Protocol A, the whole object:** `this.wait()` and `this.notifyAll()`, as in the queue above.
- **Protocol B, one group of fields:** wait on that group's lock. A `Point` that may not leave a box waits on `lockY` for moves in `y`:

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

A thread stuck in `up` never blocks moves in `x`, which use `lockX`.

- **Protocol C, several objects:** wait on the one lock object that stands for all of them, for example `lockL1L2.wait()` and `lockL1L2.notifyAll()` inside `synchronized (lockL1L2)`.

### The pattern, and why every part of it matters

All three are the same pattern; only the object `o` changes.

```java
synchronized (o) {
    while (!preCondition())
        o.wait();
    ... // change the state
    o.notifyAll();
}
```

Each part prevents a specific bug. Here they are, one at a time.

**1. `while`, not `if`.** With `if`, a thread does not recheck after it wakes up.

The queue is empty, and T2 and T3 both wait in `remove`. T1 adds one item and calls `notifyAll`, which wakes both. T2 removes the item. T3, with `if`, continues past the check and removes from an empty queue. With `while`, T3 checks again, finds the queue empty, and goes back to waiting. (A thread can also wake up without any notify at all, which is one more reason to recheck.)

**2. The check and the action in one `synchronized` block.**

```java
synchronized (this) { while (lst.size() == capacity) wait(); }
synchronized (this) { lst.add(obj); notifyAll(); }      // bug: two blocks
```

The queue has one free place. T1 and T2 both pass the check in the first block, both leave it, and then both add. Now the queue is over capacity. The check is only meaningful if nothing can change between it and the action.

**3. The check and the `wait` in one `synchronized` block.** Suppose the check and the `wait` were in separate blocks. The queue is full. T1 checks, finds it full, and leaves the block on its way to `wait`. Before it gets there, T2 removes an item and calls `notifyAll`, but nobody is waiting yet, so the notification is lost. Then T1 waits for a change that has already happened, possibly forever. (Java does not even let you write it: `wait` must be called while holding the lock.)

**4. `notifyAll`, not `notify`.** `notify` wakes one thread at random, and it may be the wrong one.

The queue has capacity 1 and is empty. T2 and T3 wait in `remove`. T1 adds an item and calls `notify`, which wakes T2. T2 removes it and calls `notify`, which may wake T3, also a remover, which finds the queue empty and waits again. Meanwhile, a thread waiting in `add` was never woken. Use `notify` only when every waiting thread waits for the same condition, so any of them can proceed. You will see one in the semaphore.

**The same pattern, built by hand.** An exam (18-b) asked for this waiting without `synchronized`, so without `wait` and `notify`. The answer had to keep every part of the pattern:

- **Check under the lock, in a `while`.** There, the lock was the CAS spin lock of [Synchronization](topic:synchronization): an `AtomicBoolean`, taken with `compareAndSet(true, false)`.
- **If the condition is false:** release the lock, become Blocked, and take the lock again after waking up. There, the thread joined a set of waiting threads and went to `sleep`.
- **After the action, still under the lock, wake the waiting threads.** There, the thread called `interrupt()` on each of them, which ends their `sleep`.

Leave out any one part and the mechanism is wrong.

### Producers and consumers

The bounded queue is the heart of the **producers-consumers** problem (יצרנים-צרכנים): some threads produce items, others consume them, and a queue sits between them.

- **A producer blocks** when the queue is full.
- **A consumer blocks** when the queue is empty.

Java already has such a queue: the interface `BlockingQueue<T>`, with classes such as `ArrayBlockingQueue`. Its `put` and `take` wait exactly as the `add` and `remove` above.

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
```

## Synchronizers built on wait and notify

So far there are two ways to protect a critical section: `synchronized` (waiters are Blocked) and CAS (waiters keep running). `wait` and `notify` give a third, and with them you can fix four limits of `synchronized`:

1. **The lock is fixed in the code.** It is taken at the start of the block and released at its end. You cannot take it in one method and release it in another.
2. **You cannot *try* to lock,** and do something else if it is taken.
3. **Only one thread at a time** may be inside. There is no way to allow, say, five.
4. **There is no fairness:** the thread that waited longest is not necessarily the next to get in.

### The semaphore

A semaphore holds a number of **permits**. Up to that many threads can be inside at once.

```java
class Semaphore {
    private final int permits;    // how many may be inside together
    private int free;             // how many places are left right now

    Semaphore(int permits) { this.permits = permits; this.free = permits; }
    ...
}
```

`acquire` takes a place, waiting if there is none. It replaces `lock`.

```java
public synchronized void acquire() throws InterruptedException {
    while (free == 0)
        wait();
    free--;
}
```

`release` gives a place back. It replaces `unlock`.

```java
public synchronized void release() {
    if (free < permits)
        free++;
    notify();      // every waiter waits for the same thing: a free place
}
```

`tryAcquire` takes a place if one is free, and otherwise returns `false` at once instead of waiting.

```java
public synchronized boolean tryAcquire() {
    if (free == 0) return false;
    free--;
    return true;
}
```

That fixes limits 1, 2, and 3: `acquire` and `release` can be called anywhere, `tryAcquire` tries, and `permits` sets how many get in. With one permit, a semaphore is a lock:

```java
Semaphore sem = new Semaphore(1);

public void next() throws InterruptedException {
    sem.acquire();
    val++; val++;
    sem.release();
}
```

### A fair semaphore

Limit 4 is fairness. Keep a queue of the waiting threads, and let a thread in only when it is first in line.

```java
List<Thread> waiting = new LinkedList<>();

public synchronized void acquire() throws InterruptedException {
    waiting.add(Thread.currentThread());
    while (free == 0 || waiting.get(0) != Thread.currentThread())
        wait();
    waiting.remove(0);
    free--;
    if (free > 0 && !waiting.isEmpty())
        notifyAll();     // let the next in line check too
}
```

- **`release` must use `notifyAll`, not `notify`:** now each thread waits for a different condition ("am I first?"), and a random `notify` might wake a thread that is not first, while the first one sleeps on.
- **`tryAcquire` must also respect the line:** it returns `false` if anyone is already waiting, even if there is a free place.

### The reader-writer lock

The semaphore lets in a fixed number of threads. Often the right rule depends on **what** each thread does. The classic case: any number of threads may **read** at once, but a thread that **writes** needs the object to itself.

The class has a lock and unlock for each kind of access, and two methods that decide who may enter.

```java
class ReaderWriter {
    int activeReaders = 0, activeWriters = 0;

    public synchronized void readLock() throws InterruptedException {
        while (!allowRead()) wait();
        activeReaders++;
    }
    public synchronized void readUnlock() { activeReaders--; notifyAll(); }

    // writeLock and writeUnlock are the same, with activeWriters and allowWrite
    ...
}
```

The policy lives in the two decision methods.

```java
protected boolean allowRead()  { return activeWriters == 0; }
protected boolean allowWrite() { return activeWriters == 0 && activeReaders == 0; }
```

**A problem: writers can starve.** If readers keep arriving, there is always at least one active reader, so `allowWrite` is never true. Fix it by counting the writers who are **waiting**, and making new readers wait for them.

```java
public synchronized void writeLock() throws InterruptedException {
    waitingWriters++;
    while (!allowWrite()) wait();
    waitingWriters--;
    activeWriters++;
}

protected boolean allowRead() { return activeWriters == 0 && waitingWriters == 0; }
```

Now writers may get too much advantage. To balance, count `waitingReaders` the same way, and let readers in when more readers than writers are waiting:

```java
protected boolean allowRead() {
    return activeWriters == 0 && waitingReaders > waitingWriters;
}
```

A reader wraps its read in `rw.readLock()` and `rw.readUnlock()`. A writer wraps its change in `rw.writeLock()` and `rw.writeUnlock()`.

### The ready-made classes in Java

Java's library has these synchronizers ready. With all of them, release in a `finally` block, so that an exception cannot leave the lock taken.

- **`ReentrantLock`:** an explicit lock with `lock`, `unlock` and `tryLock`. `new ReentrantLock(true)` is a **fair** lock: it hands out the lock in the order the threads asked for it.
- **`ReadWriteLock`:** many readers at once, or a single writer. Use `rw.readLock().lock()` and `rw.writeLock().lock()`.
- **`Semaphore`:** `new Semaphore(5)` lets up to five threads in, with `acquire` and `release`.

```java
private final Lock lock = new ReentrantLock();

public long tryNext() {
    if (lock.tryLock()) {
        try {
            ... // the critical section
        } finally {
            lock.unlock();
        }
    }
    return 0;    // the lock was taken: do not wait
}
```

## Cancellation

`Thread.stop()` kills a thread on the spot, possibly in the middle of changing an object, leaving it broken. Never use it. Instead, **tell** the thread to finish, and let it finish cleanly.

**The example: producer and consumer.** One thread runs `queue.add(produce())` in an endless loop, and another runs `consume(queue.remove())` in an endless loop. How do you stop them?

**Attempt: a flag.** Give each task a `volatile boolean` that says "please stop", and check it in the loop.

```java
volatile boolean stopRequested = false;

public void run() {
    while (!stopRequested)
        queue.add(produce());
}
```

**The problem:** the producer may be **blocked** inside `queue.add`, in `wait()`, because the queue is full. It never gets back to the loop to see the flag.

**The solution: `interrupt`.** The run-time environment provides the flag, and also wakes a blocked thread: when a thread is interrupted while in `wait()` (or `sleep`, or `join`), that call throws `InterruptedException`.

```java
public void run() {
    while (!Thread.currentThread().isInterrupted())
        queue.add(produce());
}

tProducer.interrupt();     // in main: ask it to stop
```

Inside the queue, catch the exception, clean up, and pass the request on.

```java
public synchronized void add(T obj) {
    try {
        while (lst.size() == capacity)
            wait();
        lst.add(obj);
        notifyAll();
    } catch (InterruptedException e) {
        ... // any cleanup
        Thread.currentThread().interrupt();
    }
}
```

**Why call `interrupt()` again?** When `InterruptedException` is thrown, the thread's interrupted flag goes back to `false`. Calling `interrupt()` sets it again, so the loop in `run` sees it and stops.

- **Interrupted before blocking:** if the flag is already set when the thread calls `wait` or `sleep`, the exception is thrown at once.

## Liveness

### Measuring a concurrent system

How well does a system perform? Four measures:

- **Throughput:** operations per unit of time.
- **Latency:** the time from a request until it is done.
- **Efficiency:** throughput (or latency) relative to the resources used, such as processors and memory.
- **Scalability:** how much throughput or latency improves when you add resources.

Even a system whose logic is perfectly efficient can score badly, because its threads spend time waiting:

- **in any system:** waiting for I/O, or for the processor because the scheduler is not fair,
- **in a concurrent system:** waiting for a lock (Blocked, or spinning on CAS), or waiting for a precondition (in `wait`).

**Liveness** is the ability of a concurrent program to do its work in reasonable time. When that waiting gets out of hand, the system has a liveness problem. There are three classic ones.

:::definition id=def-liveness title="Deadlock, livelock, and starvation" source="materials/lectures/Chapter 8 - Concurrency.pptx"

- **Deadlock (נעילה הדדית):** two or more threads are blocked forever, each waiting for a lock that another one holds. The usual fix is to make every thread acquire locks in the same global order.
- **Livelock:** the threads are not blocked, but they spend all their time reacting to each other, so none of them gets any work done.
- **Starvation (הרעבה):** a thread that is ready to run is passed over again and again, because other threads keep getting the resource first.
:::


### Livelock

The threads are running, but none of them makes progress, because each keeps undoing the other's chance.

- **The everyday example:** two people meet in a corridor. Both step to the same side, then both step to the other side, again and again.
- **When it happens:** the threads run symmetric code, and the schedule keeps repeating in the same rhythm.
- **The fix:** break the symmetry with randomness, for example `sleep` for a random time before trying again.

### Starvation

A thread is ready to run, but always loses: another thread always gets the lock first, or is always the one that `notify` wakes. Java's `synchronized` and `wait`/`notify` make no promise of fairness, so this can happen.

- **A greedy thread:** one thread holds the shared resource for a long time, or takes it again and again. With 100 threads that all loop on one `synchronized` method, some may never get in.
- **Priority scheduling:** a low-priority thread keeps losing to high-priority ones.
- **The fix:** a fair mechanism, such as the fair semaphore.

### Deadlock

A group of threads is Blocked, and only threads from the same group could release them, which they cannot, because they are blocked too. There are two kinds.

**1. Waiting for each other's locks.** Swapping the values of two `Even` objects needs both locks.

```java
public void swap(Even other) {
    synchronized (this) {
        synchronized (other) {
            int tmp = other.val; other.val = val; val = tmp;
        }
    }
}
```

Take two `Even` objects, `e1` and `e2`. T1 calls `e1.swap(e2)` and locks `e1`. At the same moment, T2 calls `e2.swap(e1)` and locks `e2`. Now T1 waits for `e2`, which T2 holds, and T2 waits for `e1`, which T1 holds. Forever.

Four ways out:

1. **One lock for both** (protocol C). Correct, but every access to either object now locks both.
2. **Lock the first, *try* the second** (`tryAcquire`), and if it fails, release the first and start over. Risks livelock.
3. **Avoid locks altogether,** for example with immutable objects.
4. **Resource ordering, the standard fix.** All threads take the locks in the same global order. Deadlock needs a cycle, and a fixed order makes a cycle impossible.

For the order, use each object's identity number, `System.identityHashCode`:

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

Now both T1 and T2 lock the same object first. Whichever comes second waits while holding nothing, and the first finishes.

- **The same deadlock can hide in a call.** A `synchronized` method that calls a `synchronized` method of another object also takes two locks, one inside the other: `red.mix(blue)` in one thread and `blue.mix(red)` in another, where `mix` is `synchronized` and calls `other.match()`, which is `synchronized` too.

**2. Waiting for each other's preconditions.** Each thread waits in `wait()` for a condition that only another waiting thread could make true.

**An exam example:** a home water purifier. A consumer pours dirty water into the dirty-water tank and takes clean water from the clean-water tank. A purifier takes dirty water and puts clean water.

- **The deadlock:** if both tanks are full, the consumer cannot pour (the dirty tank is full) and the purifier cannot put (the clean tank is full). Each waits for the other.
- **A fix: break the symmetry.** An extra thread wakes up now and then, detects that state, and spills some water from one tank.

### The dining philosophers

All three problems meet in one classic example. Philosophers sit around a table, with one fork between each pair. A philosopher thinks, then eats, and eating needs both neighboring forks.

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

**Problem 1: deadlock.** Everyone picks up the left fork at the same time, and waits forever for the right one.

**Fix: resource ordering.** Each philosopher picks up the lower-numbered fork first.

```java
Fork first  = System.identityHashCode(left) < System.identityHashCode(right) ? left : right;
Fork second = (first == left) ? right : left;
synchronized (first) {
    synchronized (second) {
        eat();
    }
}
```

**Problem 2: starvation.** A philosopher may always lose the race for a fork to a neighbor. **Fix:** make each fork a `FairSemaphore(1)`, so forks are handed out in order of arrival.

```java
first.sem.acquire();
second.sem.acquire();
eat();
second.sem.release();
first.sem.release();
```

**Another fix for the deadlock: give up instead of waiting.** Take the left fork, *try* the right one, and if it is taken, put the left one back.

```java
left.sem.acquire();
if (right.sem.tryAcquire()) {
    eat();
    right.sem.release();
}
left.sem.release();
```

**Problem 3: livelock.** Now everyone may take the left fork, fail on the right, put it back, and repeat, all in step, forever. **Fix:** add randomness, so the rhythm breaks.

```java
left.sem.acquire();
Thread.sleep(Random.nextInt(1000));    // a random pause
if (right.sem.tryAcquire()) { ... }
```

### Telling them apart on an exam

Exams often show code and ask, for each of the three: can it happen, yes or no, and why.

- **Deadlock needs Blocked threads.** If no thread ever moves to Blocked, for example because the code only spins on CAS, there is no deadlock by definition.
- **Running without progress is livelock.** The thread gets processor time and runs lines of code, but it is stuck.
- **Locks taken in one fixed order:** no deadlock.
- **`synchronized` or a plain semaphore:** starvation is possible, because they are not fair. A fair semaphore removes it.
- **`tryAcquire` in a loop until it succeeds** is busy waiting, and exams take points off for it.
- **`wait` or `notify` outside `synchronized`** is an error.

## Practice

:::problem id=ps5-checked-exception title="An expired badge at the gym door" source="materials/sessions/SPL_PS5.pptx" kind=exercise solution_origin=derived
A gym door checks membership badges.

- **`BadgeExpiredException`** is written by the programmer, and extends `Exception`.
- **`ArithmeticException`** comes with Java, and extends `RuntimeException`. An integer division by zero throws it.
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

    static int perDoor(int visitors, int doors) {
        return visitors / doors;      // throws ArithmeticException when doors == 0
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

`main` has no `catch`. For the program to compile, (A) must be {{=throws BadgeExpiredException|throws ArithmeticException|left empty}}.

- **Checked:** a class that extends `Exception`, and not `RuntimeException`, is a checked exception.
- **Catch or declare:** `enter` declares `throws BadgeExpiredException`, so every caller of `enter` must catch it or declare it too. `main` does not catch, so it must declare.
:::

:::check id=ps5-checked-exception-q2
Which of these are true about what the compiler accepts?

- [ ] `enter` still compiles if its `throws BadgeExpiredException` is deleted, because it has a `finally`
- [x] `perDoor` compiles as written, with no `throws` and no `try`
- [ ] Every method that calls `perDoor` must wrap the call in `try/catch`
- [x] If `BadgeExpiredException` extended `RuntimeException`, `enter` would compile without its `throws` clause

- **`perDoor`:** `ArithmeticException` is unchecked, so a method may leave it undeclared, and so may its callers.
- **`enter`:** a `finally` block does not catch anything. `check` can throw a checked exception, so `enter` must catch it or declare it.
- **`extends RuntimeException`:** this makes an exception unchecked, and then the compiler asks for nothing.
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

:::check id=ps5-checked-exception-q4
A new method reads a badge with `try-with-resources`. Here both `read` and `close` throw.

```java
class BadgeReader implements AutoCloseable {
    int read() throws BadgeExpiredException {
        throw new BadgeExpiredException("badge expired");
    }
    public void close() {
        throw new IllegalStateException("reader is stuck");
    }
}

static void scan() throws BadgeExpiredException {
    try (BadgeReader r = new BadgeReader()) {
        r.read();
    }
}
```

Which of these are true when `scan()` runs?

- [ ] `close()` is skipped, because `read()` already threw
- [x] The exception that leaves `scan` is the `BadgeExpiredException`
- [ ] The `IllegalStateException` from `close()` replaces the `BadgeExpiredException`
- [x] `close()` runs although `read()` threw
- [x] The `IllegalStateException` is attached to the `BadgeExpiredException` as a suppressed exception

- **`try-with-resources` closes the resource on every exit** from the block, also when the block throws.
- **The first exception wins:** the exception from the block is the one that propagates.
- **The second is suppressed:** the exception from `close()` is attached to the first one, and `getSuppressed()` returns it.
:::
:::

:::problem id=ps7-wait-vs-spin title="A printer that waits for paper" source="materials/sessions/SPL_PS7.pptx" kind=exercise solution_origin=derived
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

The only version in which the printer thread is Blocked, and checks nothing until `refill` runs, is {{=C|A|B}}.

- **A, busy waiting:** the thread tests the condition again and again in a tight loop.
- **B, sleep and check:** the thread tests, sleeps 200 milliseconds, and tests again.
- **C, `wait`:** the thread is Blocked until another thread calls `notifyAll` on the tray. It uses no processor time while it waits.
:::

:::check id=ps7-wait-vs-spin-q2
Which of these are true about the three versions?

- [x] In A, the printer thread sees the new paper almost at once, but it keeps a processor core busy the whole time
- [ ] B spends more processor time than A
- [x] In B, the printer thread may see the new paper about 200 milliseconds after `refill` returned
- [ ] In C, the waiting thread keeps the tray's lock, so `refill` cannot enter until the wait ends
- [x] In C, `refill` can enter, because `wait()` released the tray's lock

- **A** reacts with no delay, and burns the processor. It fits only a very short wait.
- **B** uses much less processor time, and adds up to one sleep of delay.
- **C:** `wait()` releases the lock of the object it is called on. That is how `refill`, which needs the same lock, gets in. Its `notifyAll` then wakes the printer thread.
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
- **`refill` is `synchronized` on the same tray,** so the refilling thread stays Blocked at its entrance.
- **`sheets` stays 0 forever,** so the printer thread never leaves the loop.
:::

:::

:::problem id=ps8-interrupt title="Stopping a backup worker" source="materials/sessions/SPL_PS8.pptx" kind=exercise solution_origin=derived
A `BackupWorker` copies the changed files, sleeps for 10 minutes, and repeats. The main thread wants it to finish.

- **The flag:** `requestStop` sets the field `shouldStop`.
- **(A)** marks a place in the code that a question fills in. Until then, (A) is empty.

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
                /* (A) */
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

- **`interrupt` wakes a thread** that is Blocked in `sleep`, `wait` or `join`: that call throws `InterruptedException`.
- **The flag is cleared** when the exception is thrown and caught. Code that still needs the flag must set it again with `Thread.currentThread().interrupt()`.
:::

:::check id=ps8-interrupt-q3
Main calls only `t.interrupt()`, and never `requestStop()`. Which code at (A) makes the worker print `backup worker finished` right after the interrupt?

- [ ] Nothing. The `while` already sees that the thread was interrupted
- [x] `shouldStop = true;`
- [ ] `Thread.currentThread().interrupt();`
- [ ] `Thread.currentThread().stop();`

- **The loop tests only `shouldStop`.** With an empty (A), the worker catches the exception, goes around the loop, copies, and sleeps 10 more minutes.
- **`shouldStop = true`** makes the `while` end at its next test.
- **`Thread.currentThread().interrupt()` alone is not enough here.** It sets the interrupted flag again, but this loop never tests that flag. Each `sleep` would then throw at once, and the worker would copy files in a tight loop. It would be the right line if the loop tested `!Thread.currentThread().isInterrupted()`.
- **`stop` is never the answer:** it kills a thread in the middle of its work.
:::

:::check id=ps8-interrupt-q4
A programmer loses patience and calls `t.stop()` while the worker is inside `copyChangedFiles`. Which claim is right?

- [x] The thread is cut off at whatever instruction it is running, so a file can be left half-copied
- [ ] `stop` waits until the worker reaches `sleep`, and ends it there
- [ ] `stop` is safe, because it only sets the interrupted flag, the way `interrupt` does
- [ ] `stop` makes `sleep` throw `InterruptedException`, so the `catch` block runs first

`Thread.stop()` kills the thread on the spot, possibly in the middle of changing shared data, and leaves that data broken. That is why you **ask** a thread to finish, with a flag or with `interrupt`, and let it finish cleanly.
:::

:::

:::problem id=ps7-liveness-names title="Names for liveness failures" source="materials/sessions/SPL_PS7.pptx" kind=exercise solution_origin=source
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

:::check id=ps7-liveness-names-q3
Which description of the three failures is right?

- [x] Deadlock leaves both threads blocked, and livelock leaves them running
- [ ] Livelock is the failure in which the threads are blocked
- [ ] Starvation means the thread is blocked inside `wait`
- [ ] All three failures are the same cycle of two locks

- **In a deadlock,** the threads are blocked, each waiting for a lock the other holds.
- **In a livelock,** the threads keep running, reacting, releasing, and retrying, but no work finishes.
- **In starvation,** one ready thread is repeatedly passed over. It is not necessarily blocked inside `wait`.
:::

:::

:::problem id=prac-wait-queue title="A kitchen pass with room for a few plates" source="materials/notes/lecture-notes.docx.pdf" kind=exercise solution_origin=derived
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

- **`notify` wakes one waiting thread at random.** In step 4 it woke another cook, C2, which can do nothing on a full pass.
- **The thread that could go on, W2, was never woken.** Now every thread waits, although the work could continue.
- **`notifyAll`** wakes every waiting thread, and each one checks its own condition in its `while`, so the right one gets through.
:::

:::check id=prac-wait-queue-q3
A waiter with a big tray takes two plates at once. Complete the new method.

```java
public synchronized void takeTwo() throws InterruptedException {
    {{=while|if}} (plates {{=< 2|== 0|> 2}})
        {{=wait()|notifyAll()|Thread.sleep(100)}};
    plates -= 2;
    {{=notifyAll()|wait()}};
}
```

- **The condition is the method's own precondition:** it needs two plates, so it waits while `plates < 2`. With `plates == 0`, a waiter that wakes up when there is 1 plate would bring `plates` to -1.
- **`wait()` releases the lock** of the pass while the thread is Blocked, so a cook can get in. `Thread.sleep` keeps the lock, so no cook could ever put a plate.
- **`while`, not `if`:** another waiter may take the plates first, so the thread must check again after it wakes up.
- **`notifyAll()` after the change:** the cooks that wait for room must be woken.
:::
:::

:::problem id=prac-wait-semaphore title="A warehouse gate with five loading docks" source="materials/notes/lecture-notes.docx.pdf" kind=exercise solution_origin=derived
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
- **No fairness:** `notify` wakes a waiting thread at random.
- **Free placement:** `enter` and `leave` are ordinary method calls, so they may sit anywhere in the code. A `synchronized` block must release its lock where the block ends.
- **`if (free < docks)`** keeps `free` from passing the number of docks.
:::

:::check id=prac-wait-semaphore-q3
In `DockGate`, `leave` may call `notify()` and not `notifyAll()`, because {{=every waiting truck waits for the same thing, an empty dock|notify is faster than notifyAll|only one truck can wait at a time}}.

A fair gate lets the trucks in by order of arrival:

```java
class FairDockGate {
    private int free = 5;
    private final List<Thread> line = new ArrayList<>();   // the waiting trucks; index 0 is first in line

    public synchronized void enter() throws InterruptedException {
        line.add(Thread.currentThread());
        while (free == 0 || line.get(0) != Thread.currentThread())
            wait();
        line.remove(0);
        free--;
        if (free > 0 && !line.isEmpty())
            notifyAll();
    }

    public synchronized void leave() {
        free++;
        /* (A) */;
    }
}
```

Here (A) must be {{=notifyAll()|notify()|wait()}}, because {{=notify may wake a truck that is not first in line, and that truck just waits again|more than five trucks may wait|notify does not release the lock}}.

- **In `DockGate`,** any truck that wakes up can use the empty dock, so waking one is enough.
- **In `FairDockGate`,** each truck waits for a different condition: "I am first in line". If `notify` picks a truck that is not first, it goes back to `wait`, and the first in line sleeps on next to an empty dock.
- **`notifyAll`** wakes every truck. Each checks its own condition, and only the first in line goes on.
:::
:::

:::problem id=prac-wait-readers-writers title="A departures board: many displays, one updater" source="materials/notes/lecture-notes.docx.pdf" kind=exercise solution_origin=derived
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

:::check id=prac-wait-readers-writers-q3
The fix counts the updaters that wait. Complete it.

```java
private int editorsWaiting = 0;

public synchronized void startEdit() throws InterruptedException {
    {{=editorsWaiting++|viewers++|editing = true}};
    while (!mayEdit()) wait();
    {{=editorsWaiting--|viewers--|editorsWaiting++}};
    editing = true;
}

private boolean mayView() { return !editing && {{=editorsWaiting == 0|viewers == 0|editorsWaiting > 0}}; }
```

Now a display that calls `startView` while an updater waits {{=waits|gets in}}. The new risk is that {{=the displays starve if updaters keep arriving|two updaters get in together|a display and an updater deadlock}}.

- **Count on the way in, and uncount when the wait ends.** `editorsWaiting` is the number of updaters inside the `while` of `startEdit`.
- **New displays wait for a waiting updater.** The displays already inside leave one by one, `viewers` reaches 0, and the updater gets in.
- **The price:** now the updaters have the advantage. If an updater is always waiting, `mayView` is never true, and the displays starve. A balanced policy counts the waiting displays too.
:::
:::

:::problem id=exam-18b-q2 title="Two stacks in deadlock" source="materials/exams/18-b.pdf" kind=exam solution_origin=derived
A bounded stack is written without `synchronized`. A `push` on a full stack, or a `pop` on an empty stack, must move the thread to Blocked until the call can go on.

- **Not allowed:** `synchronized`, so also `wait` and `notify`, and Java's ready-made lock and semaphore classes. A thread that waits for room or for a value must not busy wait.
- **The lock:** the field `isFree`. `isFree.compareAndSet(true, false)` is atomic. If `isFree` is true, it sets it to false and returns true. Otherwise it changes nothing and returns false.
- **Given by the exam:** `sleepIfNotInterrupted()` is atomic. If the thread's interrupted flag is false, the thread sleeps with no time limit, until another thread calls `interrupt()` on it. If the flag is true, it sets the flag to false and does not sleep.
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

Lines (1) and (2) together do the job of {{=wait()|notifyAll()|interrupt()}}: the thread {{=releases the lock and becomes Blocked|keeps the lock and spins|releases the lock and spins}}.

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

:::check id=exam-18b-q2-q3
Both stacks are empty. `T1` is inside `S1.pop()` and `T2` is inside `S2.pop()`. Which of these are true?

- [ ] Each thread holds the lock of one stack and waits for the lock of the other stack
- [x] Each thread is Blocked in its sleep, and `isFree` is true in both stacks
- [x] Only a `push` can wake each thread, and the only threads that could call `push` are the two that sleep
- [ ] The loop (4) at the end of `pop` will wake them up
- [x] A thread that waits for the lock in this code spins on `compareAndSet`, so it is never Blocked because of a lock

- **This deadlock comes from waiting for a precondition, not from locks.** Line (1) released the lock before the sleep, so both locks are free.
- **The threads depend on each other:** `T1` needs a value in `S1`, which only `T2` puts there. `T2` needs a value in `S2`, which only `T1` puts there. No other thread exists.
- **Why a lock answer is wrong here:** a deadlock needs Blocked threads. Waiting for `isFree` is a busy wait, so no thread is ever Blocked on a lock in this code.
:::

:::

:::problem id=exam-24b-q2 title="A thread barrier" source="materials/exams/24-b.pdf" kind=exam solution_origin=derived
A `Barrier` lets a fixed group of threads advance together, in phases.

- **`await`** means "I have finished the current phase". If some threads have not finished it yet, the caller is Blocked until they do. When all have finished, all of them continue into the next phase.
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

- **(A):** a thread that is not the last one must be Blocked, and must release the barrier's lock so that the other threads can call `await`. Only `wait()` does both.
- **(B):** the last thread releases the whole group. `notify()` would wake only one of the waiting threads, and the others would stay Blocked.
:::

:::check id=exam-24b-q2-q2
`T1` calls `barrier.await()`, then `T2`, then `T3`. Nothing else happens.

The call of `T1` returns {{=1|0|3}}, and the call of `T3` returns {{=3|0|1}}.

`T1` returns {{=only after T3 has called await|at once|as soon as T2 has called await}}. When all three calls have returned, `iDone` is {{=0|3|1}}.

- **`ret` is saved before the wait,** so each thread returns its own place: 1, 2 and 3.
- **`T1` and `T2` wait** because `iDone` is below 3 when they arrive.
- **`T3` is the last:** it sets `iDone` back to 0 for the next phase and wakes the other two.
:::

:::check id=exam-24b-q2-q3
Five philosophers share five forks. The exam adds the two `barrier.await()` calls, with `new Barrier(5)`, so that nobody eats while somebody else still thinks.

```java
class Fork { }

class Philosopher implements Runnable {
    private Fork left, right;
    private Barrier barrier;

    Philosopher(Fork left, Fork right, Barrier barrier) {
        this.left = left; this.right = right; this.barrier = barrier;
    }

    public void run() {
        try {
            while (!Thread.currentThread().isInterrupted()) {
                think();
                barrier.await();                 // added
                Fork first  = System.identityHashCode(left) < System.identityHashCode(right) ? left : right;
                Fork second = (first == left) ? right : left;
                synchronized (first) {
                    synchronized (second) {
                        eat();
                    }
                }
                barrier.await();                 // added
            }
        } catch (InterruptedException e) { }
    }

    void think() { }
    void eat() { }
}
```

Deadlock {{=cannot happen, with or without the barrier, because the forks are taken in one fixed order|can happen, because each philosopher takes two forks|can happen only after the barrier is added}}.

Without the two `await` calls, starvation {{=can happen, because synchronized is not fair|cannot happen, because the forks are taken in one fixed order|cannot happen, because every philosopher gets a turn}}.

With the two `await` calls, starvation {{=cannot happen, because after each phase every thread waits for all the others|can still happen, because synchronized is not fair|can happen, because await is not fair}}.

- **Deadlock:** resource ordering. Every philosopher locks the fork with the lower identity number first, so no cycle of waiting can form.
- **Starvation before the change:** `synchronized` does not promise that the thread that waited longest gets the lock, so in theory one philosopher may lose again and again.
- **Starvation after the change:** a philosopher that ate must wait in `await` until all five have eaten. So the Blocked philosophers must get their forks.
- **Livelock:** it cannot happen in either version. No thread gives up and tries again.
:::

:::

To sum up, a thread that must wait for a precondition calls `wait` inside a `while` loop, in one synchronization block with the check and the operation, and every change ends with `notifyAll`. On top of that mechanism you can build semaphores, fair semaphores, and reader-writer locks, and you must watch for the three liveness failures: livelock, starvation, and deadlock.

- **Next:** [Networking](topic:networking) moves from threads inside one process to communication between processes.
