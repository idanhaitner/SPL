---
id: synchronization
title: Synchronization
blurb: "Immutable objects, locks and their protocols, visibility, thread-safe class patterns, and lock-free compare-and-set."
sources:
  - "materials/notes/lecture-notes.pdf"
  - "materials/lectures/lecture-08-concurrency.pptx"
  - "materials/sessions/ps-06.pptx"
  - "materials/sessions/ps-06-dolav.pptx"
  - "materials/sessions/ps-07-dolav.pptx"
  - "materials/sessions/ps-08.pptx"
  - "materials/sessions/ps-08-dolav.pptx"
  - "materials/sessions/ps-10.pptx"
  - "materials/exams/exam-2015-a.pdf"
  - "materials/exams/exam-2015-a-solution.pdf"
  - "materials/exams/exam-2017-a.pdf"
  - "materials/exams/exam-2017-a-solution.pdf"
  - "materials/exams/exam-2017-b.pdf"
  - "materials/exams/exam-2017-b-solution.pdf"
  - "materials/exams/exam-2020-b.pdf"
  - "materials/exams/exam-2020-b-solution.pdf"
  - "materials/exams/exam-2024-c.pdf"
  - "materials/exams/exam-2024-c-solution.pdf"
---

This chapter goes through the ways to keep a concurrent run safe and correct. The methods differ, and so do their costs.

## Three strategies

Broadly, there are three strategies for safety and correctness, which you will meet in many forms in this chapter.

- **Prevent shared state of memory:**
  - make sure an object is reached by only one thread, so every thread works "modularly" on different objects. This is called **thread confinement**: a resource that only one thread reaches needs no synchronization,
  - make sure every thread reaches only part of an object (every thread reaches different fields of the object),
  - give every thread its own copies of the objects, and merge the results at the end.
- **Synchronize the threads' access** to the objects.
- **Let the threads work on the shared object as usual,** and when a problem occurs in safety or correctness, detect it and try again.

## Immutable objects

The first strategy removes the problem at its root: if no thread can change an object, there is nothing to protect.

Assignment is not essential to programming, so a class can be designed with no assignment after construction.

- **Every field is `private final`,** so it is set once, in the constructor, and the constructor checks the invariant.
- **A command does not change the object.** It returns a new object with the new value.
- **The class is `final`,** so no subclass can add a field that changes.
- **A getter never exposes a field that could be changed,** so object fields must be immutable too.
- **`this` does not escape during construction:** the constructor does not hand `this` to another thread or object, which could see the fields before they are set.
- **`final` is like C++'s `const` only for the field itself:** a `final` field always refers to the same object, but that object can still change if it is mutable.
- **A field that refers to a mutable object** is allowed only if it is private, never returned or exposed to a caller, the only reference to that object, and the object is not changed after construction.

```java
final class Even {
    private final int val;

    Even(int val) throws Exception {
        if (val % 2 != 0) throw new Exception("Odd number!");
        this.val = val;
    }

    public int get() { return val; }
    public Even next() { return new Even(val + 2); }   // a new object
}
```

Such an object can be shared by any number of threads with no locking, because nobody can catch it in the middle of a change.

**The catch: you must use the returned copy.** Java's `String` works this way, and forgetting it is a classic bug.

```java
String s = "abc";
s.replaceAll("b", "d");       // returns "adc", which is thrown away
System.out.print(s);          // abc
s = s.replaceAll("b", "d");
System.out.print(s);          // adc
```

**With threads, each thread gets its own new copy,** and the results are merged at the end. Two threads that each advance the same `Even` by 2:

```java
class Adder implements Runnable {
    Even e;
    Adder(Even e) { this.e = e; }
    public void run() { e = e.next(); }     // its own new Even
}
```

```java
Even e = new Even(0);
Adder a1 = new Adder(e), a2 = new Adder(e);
// run a1 and a2 on two threads, then join both
e = new Even(a1.e.get() + a2.e.get() - e.get());   // 2 + 2 - 0 = 4
```

Each adder ended with its own `Even` holding 2. The merge adds what each one contributed.

**When is this worth it?** For objects that are cheap to copy and easy to merge, such as numbers, strings, dates, and colors. These are **value objects**: what matters is their value, not their place in memory. Java's `String`, `Integer`, `Long`, `Double`, and `Boolean` are all immutable.

- **It also fits data that is read a lot and rarely changed,** such as a configuration.
- **It does not fit a big data structure that changes often.** Every change copies the whole structure, and merging the copies afterward is hard. Exams ask you to compare the two designs.

## Synchronizing access with a lock

The second strategy makes sure that two threads never run a "critical" piece of code on the same object at the same time. The first thread to arrive gets in; the others move to the Blocked state and wait.

The run-time environment provides two operations for this.

- **`lock(O)`:** if nobody holds `O`, the current thread takes it. Otherwise the thread is blocked until `O` is released.
- **`unlock(O)`:** the current thread releases `O`, and the threads waiting for it become Runnable again.

To support this, every object carries a record of which thread holds it, and a list of the threads waiting for it. Java writes the pair as a block:

```java
synchronized (o) {     // lock(o)
    ...
}                      // unlock(o)
```

:::definition id=def-critical-section title="Critical section and mutual exclusion" source="materials/lectures/lecture-08-concurrency.pptx"
A **critical section** (אזור קריטי) is a stretch of code that at most one thread may execute at a given moment.

- **Mutual exclusion (מניעה הדדית)** is the guarantee that only one thread at a time is inside the critical section. A lock, also called a mutex, enforces it.
- **A `synchronized` method** locks the object `this` for the whole method.
- **A `synchronized (obj)` block** locks the object `obj` for the length of the block.
:::

A few more facts about `synchronized`:

- **Every Java object can serve as a lock.** The lecture calls the lock inside an object its **monitor**.
- **A `static synchronized` method** has no `this`. It locks the object that represents the class.
- **The lock is released when the thread leaves the block,** whether by reaching the end, by `return`, or by an exception.
- **No fairness:** when the lock is released, any of the waiting threads may get it, not necessarily the one that waited longest.

How do you use locks to make a whole class safe for many threads ("thread-safe")? The notes give three protocols.

### Protocol A: full synchronization

**Every** access to a field, reading or writing, happens while holding the lock on the object.

```java
public int get() {
    synchronized (this) { return val; }
}

public void next() {
    synchronized (this) { val++; val++; }
}
```

- **Three threads call `e.next()`:** one gets in, the other two wait. Each `next` runs whole, so `e` goes 0, 2, 4, 6.
- **One thread calls `next` while another calls `get`:** `get` also needs the lock, so it can never see the odd value in the middle of `next`.

Locking the whole method is so common that Java has a shortcut. These two are the same:

```java
public int get() { synchronized (this) { return val; } }
public synchronized int get() { return val; }
```

`synchronized` belongs to the method's code, not its signature. An interface cannot declare a method synchronized, and a subclass that overrides a synchronized method must write `synchronized` again.

You do not have to lock the whole method. A block can cover only the lines that touch the fields.

### Protocol B: partial synchronization

If the methods split into groups that touch **different fields**, each group can have its own lock. Then threads working on different groups do not wait for each other.

A `Point` has `x` and `y`. The methods that use `x` never touch `y`, and the other way around.

```java
class Point {
    int x, y;
    Object lockX = new Object(), lockY = new Object();

    public void up()    { synchronized (lockY) { y++; } }
    public int getY()   { synchronized (lockY) { return y; } }

    public void right() { synchronized (lockX) { x++; } }
    public int getX()   { synchronized (lockX) { return x; } }
}
```

If T1 calls `p.up()` and T2 calls `p.right()`, they run at the same time. With one lock on `this`, one of them would wait for no reason.

### Protocol C: one lock for several objects

Sometimes one operation must touch two objects together, for example moving an item from list `l1` to list `l2`. Create one lock object that stands for both, and use it for every access to either list.

```java
Object lockL1L2 = new Object();

synchronized (lockL1L2) {
    l2.add(l1.remove(0));
}
```

## More consequences of the lock

`synchronized` does more than keep threads apart.

### Visibility

Each processor has its own cache. Two threads on different processors can each read an old copy of the same field from their own cache, even though the heap is "shared".

```java
Even e = new Even(0);
// two threads each call e.next(), and main joins them
System.out.println(e.get());    // can print 0!
```

Even if the two threads ran perfectly in turn and left 4 in memory, the main thread's processor might still be reading 0 from its cache.

- **Entering or leaving a `synchronized` block** brings the processor's cache up to date with RAM, so a synchronized `get` always sees 4.
- **Without `synchronized`,** declare the field `volatile`. That forces every read and write of it to go to RAM, not the cache.

```java
volatile Even e;    // a field: every access goes to RAM
```

`volatile` also makes a single read or write of the field atomic, even when the value takes more than one cell, such as a `long`. It does **not** make a read-modify-write atomic.

- **`volatile`** guarantees visibility for a variable, and limits how the compiler and processor may reorder instructions around it.
- **Visibility** means that once one thread writes the variable, a later read by another thread sees the new value, rather than an old copy kept in a register or cache.
- **`volatile` does not make `count++` atomic.** For that, the read, the change, and the write must happen as one action: inside one `synchronized` block, or as one compare-and-swap.

**A flag that publishes data.** One thread prepares `data` and then raises `ready`. Another thread prints `data` once it sees `ready`.

```java
static int data = 0;
static boolean ready = false;

// thread A                 // thread B
data = 42;                  if (ready)
ready = true;                   System.out.println(data);
```

Without `volatile`, three outcomes are possible:

- **42 is printed:** B runs after A, and sees both writes.
- **Nothing is printed:** B runs before A, or B keeps reading an old cached `ready`.
- **0 is printed:** the compiler or processor reordered A's two lines, so B saw `ready` before `data`.

Declaring `static volatile boolean ready` removes the third outcome.

- **The rule:** a write to a `volatile` variable **happens-before** every later read of that variable. Everything thread A wrote before `ready = true` is visible to a thread that reads `ready` as `true`.
- **So 0 cannot be printed.** 42 or nothing still can, because `volatile` does not decide which thread runs first.

**The typical use of `volatile`** is a simple signal between threads, such as a stop flag.

```java
volatile boolean stop = false;

Thread t = new Thread(() -> {
    while (!stop) { /* work */ }
});
// later, in another thread:
stop = true;
```

Without `volatile`, the worker might keep reading an old `false` from its cache and never stop.

:::check id=chk-volatile
Two threads execute `count++` on a field declared `volatile int`. Is the increment atomic?

- [ ] Yes. `volatile` makes the operation atomic
- [x] No. `volatile` guarantees memory visibility only, and a read-modify-write needs synchronization
- [ ] Yes. Writes of an `int` are atomic in hardware

- **`volatile` only affects visibility:** `count++` is still three separate steps, and another thread can still slip in between them.
- **To make the increment atomic,** run the three steps under one lock, or use a compare-and-swap, for example with `AtomicInteger`.
:::


### Code reordering

The compiler may also change the order of lines, when the result looks the same to one thread.

```java
i++;            // may run as:   j++;
j++;            //               i++;
```

If `j` was just written, its value is still in a register, so incrementing `j` first saves a read from memory. In a serial program nobody can tell. Between threads, another thread might see `j` change before `i`.

The compiler does not move code across operations whose result could change, such as an `if`, a call to a procedure, or a `synchronized` block.

## Design patterns for thread-safe classes

### 1. Adding a method to a thread-safe class

Java's `Vector` is thread-safe: every method is safe by itself. That is not enough for two calls in a row.

```java
if (!v.contains(5))
    v.add(5);
```

Between `contains` and `add`, another thread can add 5, so 5 ends up in the vector twice. The two calls must run as one, under the same lock the vector uses:

```java
synchronized (v) {
    if (!v.contains(5))
        v.add(5);
}
```

This is called **client-side locking**: the users of the class take the same lock that its methods use.

:::check id=chk-client-lock
`Vector.contains` and `Vector.add` each lock `this`. Why is `if (!v.contains(5)) v.add(5);` still a race?

- [ ] Because `Vector` does not lock its methods
- [x] Because the lock is released between the two methods
- [ ] Because `contains` returns a copy of the vector

- **Each method is safe on its own,** but the lock is released after `contains` returns, before `add` starts.
- **The fix:** make the pair one action, either by having the caller lock `v` around both calls, or by giving the class a single method that does both under its lock.
:::


If this operation is common, it belongs inside the class. A first try extends `Vector`:

```java
class MyVector<T> extends Vector<T> {
    public synchronized void addIfAbsent(T obj) {
        if (!contains(obj)) add(obj);
    }
}
```

**The problem:** `addIfAbsent` locks `this`. Who promised that `Vector`'s own methods lock `this` too? They might use another lock, or another mechanism altogether. If so, `add` from another thread can still slip into the middle.

A second try overrides every method of `Vector`, each `synchronized` and calling `super`. That fixes the lock, but if one method is forgotten, or a new one is added to `Vector` in a future JDK, it still compiles and silently uses the old lock.

**The solution: delegation.** Do not inherit. Keep a `Vector` inside, and implement its interfaces yourself, every method synchronized on `this`.

```java
class MyVector<T> implements List<T> {
    private Vector<T> v = new Vector<>();

    public synchronized boolean contains(T obj) { return v.contains(obj); }
    public synchronized void add(T obj)         { v.add(obj); }
    public synchronized void addIfAbsent(T obj) {
        if (!v.contains(obj)) v.add(obj);
    }
    ...   // the same for every method of List
}
```

Nobody outside can reach the inner vector, so every access goes through your lock.

**What the pattern teaches:**

- **A thread-safe class still cannot be used like serial code.** Operations that depend on each other, such as a check and an action, must be locked together.
- **If you do not know exactly how a class protects itself,** make sure your code and the class use one and the same mechanism.

### 2. Walking over a data structure

A walk over all the items takes a long time, and other threads may change the structure in the middle.

```java
public void printAll() {
    Iterator<T> it = iterator();
    while (it.hasNext())
        System.out.println(it.next());
}
```

Between `hasNext` and `next`, another thread may remove the last item. A bank has the same problem when it sums all the accounts while a transfer is moving money between two of them.

There are three solutions, each with its own cost.

**Solution A: lock the whole walk.**

```java
public synchronized void printAll() { ... }
```

Correct, but nobody else can touch the structure for the whole walk, like a bank that closes its accounts to customers every night.

**Solution B: walk over a copy (a snapshot).** Lock only to copy, then walk the copy with no lock, because no other thread knows the copy.

```java
public void printAll() {
    MyVector<T> copy;
    synchronized (this) { copy = clone(); }   // short: just the copy
    for (T item : copy)
        System.out.println(item);             // long: no lock needed
}
```

This costs memory and time for the copy. And if the walk changes the items, the copy has to be merged back at the end, which can get complicated.

**Solution C: optimistic try and fail.** Walk with no lock at all, but **detect** when someone changed the structure during the walk, and start again. This fits structures that are read far more often than they are changed.

The detection uses a **version number**: every command that changes the vector increases it.

```java
int version = 0;

public synchronized void add(T obj) {
    super.add(obj);
    version++;
}
// the same for remove, and every other command
```

The iterator remembers the version it started with, and every `next` checks it.

```java
public T next() {
    synchronized (MyVector.this) {
        if (version != origVersion)
            throw new ConcurrentModificationException();
        return get(index++);
    }
}
```

The walk catches the exception and tries again.

```java
public void printAll() {
    try {
        for (T item : this)
            System.out.println(item);
    } catch (ConcurrentModificationException e) {
        printAll();      // someone changed it: start over
    }
}
```

The same idea works for any action, not only printing: pass the action as a parameter to a method like `applyAll`, and retry the whole walk on the exception.

### 3. A thread-safe singleton

A **singleton** is a class that has exactly one instance in the program, with one global way to reach it. The naive version builds the instance on the first call.

```java
class ClassicSingleton {
    private static ClassicSingleton instance = null;

    private ClassicSingleton() { }

    public static ClassicSingleton getInstance() {
        if (instance == null)
            instance = new ClassicSingleton();
        return instance;
    }
}
```

With one thread this works. With two, both can see `null` and each builds its own object: the same check-then-act race as `contains` and `add`. The practical session goes through the fixes.

- **Eager initialization:** `private static final ClassicSingleton instance = new ClassicSingleton();`. The instance is built when the class is loaded, so there is no race. The cost: it is built even if the program never uses it.
- **A `synchronized` getter:** correct, because the check and the construction are one critical section. The cost: every later call still takes the lock, and may be blocked.
- **Checking for `null` twice** tries to skip the lock on later calls. It looks correct, and it is not.
- **A holder class:** the session's solution.

**Why checking twice fails.** This version is called **double-checked locking**. Look at the first `if`, which runs without the lock.

```java
public static ClassicSingleton getInstance() {
    if (instance == null) {                               // first check, no lock
        synchronized (ClassicSingleton.class) {
            if (instance == null)                         // second check, with the lock
                instance = new ClassicSingleton();
        }
    }
    return instance;
}
```

The second check is needed: while a thread waited for the lock, another thread may have built the instance. The problem is the line with `new`, which is not one atomic step. It allocates memory, runs the constructor, and stores the address in `instance`. The compiler and the processor may store the address **before** the constructor has finished.

| Step | T1, inside the lock | T2 |
| --- | --- | --- |
| 1 | Allocates memory for the object | |
| 2 | Stores the address in `instance` | |
| 3 | | First check: `instance` is not `null`, so it skips the lock |
| 4 | | Returns, and uses an object whose constructor has not finished |
| 5 | Runs the constructor | |

- **A temporary variable does not help.** Writing `ClassicSingleton x = new ClassicSingleton(); instance = x;` looks safer, but the compiler may turn it back into the same code.
- **Beyond the session:** declaring `instance` as `volatile` forbids this reordering and repairs the code. The holder class is simpler.

**The holder class.** The instance sits in a small inner class of its own.

```java
class Singleton {
    private Singleton() { }

    private static class Holder {
        static final Singleton INSTANCE = new Singleton();
    }

    public static Singleton getInstance() { return Holder.INSTANCE; }
}
```

- **`Holder` is initialized only at the first call to `getInstance`,** so the instance is still created lazily.
- **Java guarantees that a class is loaded and initialized once,** and that its static fields are published safely. So no lock is written, and none is taken on later calls.

## Lock-free synchronization

A lock has a cost: moving a thread to Blocked and back takes time, often more than the short critical section it waits for. The third approach never blocks a thread. A waiting thread simply keeps trying.

It relies on a processor operation called **compare-and-set** (CAS). In one atomic step, it reads a cell, compares it with an expected value, and writes a new value only if they match.

```cpp
boolean cas(int* address, int oldVal, int newVal) {   // done by the hardware, atomically
    if (*address == oldVal) { *address = newVal; return true; }
    return false;
}
```

Java exposes it through `AtomicInteger`, `AtomicBoolean`, `AtomicReference<T>`, and so on. The pattern for every command is a retry loop:

1. Read the current value.
2. Compute the new value from it.
3. `compareAndSet(old, new)`. If someone changed the value in between, it fails, so go back to step 1.

The `Even` class with CAS:

```java
private AtomicInteger val = new AtomicInteger(0);

public int get() { return val.get(); }

public void next() {
    int oldVal, newVal;
    do {
        oldVal = val.get();
        newVal = oldVal + 2;
    } while (!val.compareAndSet(oldVal, newVal));
}
```

- **T1 and T2 both read 0** and both compute 2.
- **Only one `compareAndSet(0, 2)` succeeds.** The other finds 2 instead of 0, so it fails.
- **The loser loops:** it reads 2, computes 4, and succeeds. The result is 4, and no thread was ever blocked.
- **How long can a thread loop?** A round fails only because another thread succeeded. If n threads call `next` once at the same time, the first needs one round, the second at most two, and the last at most n.
- **Is it faster than a lock?** Often, because no thread is put to sleep and woken again. It is not a rule: when many threads fight over one cell, the failed rounds are wasted work.
- **Ready-made:** `AtomicInteger` already has this loop inside methods such as `incrementAndGet()` and `addAndGet(2)`.

**The same pattern on a linked list.** Adding at the head is "read the head, build a link pointing at it, make it the new head". Two threads can both read the same head, and one link is lost. With CAS, the loser simply retries.

```java
AtomicReference<Link<T>> head = new AtomicReference<>(null);

public void add(T obj) {
    Link<T> oldHead, newHead;
    do {
        oldHead = head.get();
        newHead = new Link<>(obj, oldHead);
    } while (!head.compareAndSet(oldHead, newHead));
}
```

Removing the first link uses the same loop. The check for an empty list is inside the loop, because the list may become empty between two rounds.

```java
public T removeFirst() {
    Link<T> oldHead;
    do {
        oldHead = head.get();
        if (oldHead == null) throw new NoSuchElementException();
    } while (!head.compareAndSet(oldHead, oldHead.getNext()));
    return oldHead.getData();
}
```

- **Methods that only read need no loop.** `size` and `contains` read `head` once and walk from there. A link never changes after it is built, so they see the list exactly as it was at that moment.
- **The difference is easy to see.** Two threads each add 100,000 items. The lock-free list always ends with 200,000. In one run, Java's regular `LinkedList` ended with 188,393, because links were lost.

**Set a link only if it is still empty.** Exam solutions often use one `compareAndSet(null, ...)` with no loop. Here `left` is an `AtomicReference` to the left child of a tree node:

```java
if (!left.compareAndSet(null, new Node<>(data)))   // another thread filled it first
    left.get().insert(data);                       // so go on from the node that is there
```

A plain `if (left == null) left = new Node<>(data);` is a check-then-act race: two threads can both see `null`, and one new node overwrites the other.

### Three traps with compareAndSet

Using an atomic class does not make the code around it safe. The practical session shows three ways to get it wrong.

**Trap 1: the check is outside the loop.** A balance may never go below zero. This `withdraw` checks once, and then retries only the update.

```java
public boolean withdraw(int amount) {
    if (balance.get() < amount) return false;      // checked once, too early
    int old;
    do {
        old = balance.get();
    } while (!balance.compareAndSet(old, old - amount));
    return true;
}
```

The balance is 100, and two threads withdraw 80 each.

| Step | T1 | T2 | Balance |
| --- | --- | --- | --- |
| 1 | Checks: 100 is enough | Checks: 100 is enough | 100 |
| 2 | Reads 100, sets 20 | | 20 |
| 3 | | Reads 20, sets -60 | -60 |

T2's `compareAndSet` succeeded, because 20 really was the current value. Nobody asked again whether 20 is enough. **Every decision that depends on the old value must be made inside the loop, on the value that `compareAndSet` will compare:**

```java
do {
    old = balance.get();
    if (old < amount) return false;                // checked again in every round
} while (!balance.compareAndSet(old, old - amount));
```

**Trap 2: two atomic variables are not one atomic step.** `x` starts at 100 and `y` at 0. `transfer` lowers `x` by 1 in one loop, and then raises `y` by 1 in a second loop. `total` returns `x.get() + y.get()`. The sum should always be 100.

- **`total` can return 99:** it runs between the two loops of `transfer`.
- **`total` can return 101:** it reads `x` as 100, then a whole `transfer` runs, and then it reads `y` as 1.

The fix is to keep both values in one immutable object, and to hold that object in a single `AtomicReference`. Then one `compareAndSet` replaces both values together, and one `get` reads both together.

**Trap 3: references are compared with `==`.** `compareAndSet` on an `AtomicReference` asks whether it is the **same object**, not whether the contents are equal.

```java
AtomicReference<String> ref = new AtomicReference<>(new String("hello"));
ref.compareAndSet(new String("hello"), "world");    // false: equal text, another object
```

So the expected value must be the reference that `get` returned, never a new object that looks the same.

### What lock-free gives, and what it does not

**The limits of lock-free code,** from the practical session:

- **It cannot block a thread,** and some structures need that, such as a blocking queue.
- **It is harder to write.**
- **When the state is complex,** an update may have to copy a lot of data. Then `synchronized` may be the better choice.

Java's regular collections are not thread-safe. The library has ready-made safe ones: `ConcurrentHashMap` and `ConcurrentLinkedQueue` (lock-free), `CopyOnWriteArrayList` (many reads, few writes), and `Collections.synchronizedList`, which puts one coarse lock around a list.

**What "lock-free" really means.** You could also write a lock out of CAS:

```java
AtomicBoolean lock = new AtomicBoolean(false);

while (!lock.compareAndSet(false, true));   // spin until you get the lock
... // critical code
lock.set(false);                            // release it
```

No thread is ever Blocked here, but it is **not** lock-free in the full sense. If the thread holding the lock loses the processor in the middle, every other thread spins uselessly until it comes back. In the retry pattern above, by contrast, some thread always succeeds and moves on. Lock-free means both:

- **no waiting thread is moved to Blocked,**
- **no thread is stuck behind another thread that has not finished its critical code.**

## The same lock in C++

The practical session translates the Java lock and thread into C++.

- **`std::lock_guard<std::mutex>`** locks the mutex when it is created, and unlocks it automatically when it goes out of scope, even on an early return. It is the RAII version of `synchronized (mutex)`.
- **`std::thread`** runs a function on a new thread, and `join` waits until that function returns.
- **A common mistake:** if a `std::thread` object is destroyed while it is still joinable, meaning neither `join` nor `detach` was called, the program calls `std::terminate`.

```cpp
std::mutex m;

void task(int id) {
    std::lock_guard<std::mutex> lock(m);     // the constructor locks m
    std::cout << "Task " << id << std::endl;
}                                            // the destructor unlocks m

int main() {
    std::thread t1(task, 1);                 // starts running task(1) on a new thread
    std::thread t2(task, 2);
    t1.join();                               // wait for each thread
    t2.join();
}
```

- **There is no `Runnable` in C++.** A thread gets the function to run. To run a method of an object, pass a pointer to the method and a pointer to the object: `std::thread t(&Task::run, &task1);`.
- **The lock is the programmer's job:** Java's `synchronized` releases the lock by itself, and in C++ the destructor of the `lock_guard` does it (RAII).

## Practice

:::problem id=dolav-ps7-ready-flag title="A heater that should stop" source="materials/sessions/ps-07-dolav.pptx" kind=exercise solution_origin=derived
- The heater thread spins in a loop until `running` becomes `false`, and then prints `target`.
- The main thread sets `target`, and then clears `running`.
- No lock is used, and no field is `volatile`.

```java
class Heater {
    static int target = 0;              // degrees
    static boolean running = true;

    public static void main(String[] args) {
        Thread heater = new Thread(() -> {
            while (running) { }         // keep heating
            System.out.println(target);
        });
        heater.start();
        target = 21;
        running = false;
    }
}
```

:::check id=dolav-ps7-ready-flag-q1
As written, which outcomes are possible?

- [x] The heater prints 21
- [ ] The heater prints a number that is neither 0 nor 21
- [x] The heater never leaves the loop, and prints nothing
- [x] The heater prints 0

- **21:** the heater sees both of main's writes.
- **Never leaves the loop:** nothing forces the heater to read `running` from memory again, so it may keep using the old `true` forever.
- **0:** main's two writes may be reordered, or the heater may see the new `running` but an old `target`.
- **No other number:** `target` only ever holds 0 or 21.
:::

:::check id=dolav-ps7-ready-flag-q2
Now only `running` is changed, to `static volatile boolean running = true;`. Which outcomes are still possible?

- [ ] 21 or 0
- [ ] 21, or a loop that never ends
- [x] Only 21
- [ ] 21, 0, or a loop that never ends

- **The loop must end:** every read of a `volatile` field goes to memory, so the heater sees `false` after main writes it.
- **0 is ruled out:** main writes `target = 21` before the `volatile` write, so a thread that reads `running` as `false` also sees 21.
:::
:::

:::problem id=ps6-average-safe title="A parallel average" source="materials/sessions/ps-06.pptx" kind=exercise solution_origin=derived
- `arrAverage` splits the array into `numThreads` slices, one thread per slice.
- Each thread sums its own slice, and stores the result in its own cell of `partialSums`.
- The main thread joins every thread, adds the cells, and divides by the array's length.

```java
class Stats {
    public static double arrAverage(int[] data, int numThreads) throws InterruptedException {
        Thread[] threads = new Thread[numThreads];
        long[] partialSums = new long[numThreads];
        int chunkSize = data.length / numThreads;

        for (int i = 0; i < numThreads; i++) {
            int index = i;
            int start = i * chunkSize;
            int end = (i == numThreads - 1) ? data.length : start + chunkSize;
            threads[i] = new Thread(() -> {
                long sum = 0;
                for (int j = start; j < end; j++) sum += data[j];
                partialSums[index] = sum;
            });
            threads[i].start();
        }

        long totalSum = 0;
        for (int i = 0; i < numThreads; i++) {
            threads[i].join();
            totalSum += partialSums[i];
        }
        return totalSum / (double) data.length;
    }
}
```

:::check id=ps6-average-safe-q1
Is `arrAverage` safe and correct?

- [ ] No. `partialSums` is shared by all the threads, so their writes can collide
- [x] Yes. Each thread writes only its own cell, and main reads a cell only after it joined that thread
- [ ] No. Several threads read `data` at the same time with no lock
- [ ] Yes, but only because `join` makes the threads run one at a time

- **No cell is written by two threads.** Thread `i` writes only `partialSums[index]`, and `sum` is a local variable on its own stack.
- **Main reads `partialSums[i]` only after `threads[i].join()`,** when that thread has finished.
- **`data` is only read,** and reading needs no lock when nobody writes.
- **`join` does not serialize the threads.** They were all started before the first `join`.
:::

:::check id=ps6-average-safe-q2
A teammate replaces the array `partialSums` with one `static long totalSum`. Every thread ends like this, and main reads the total after joining all threads.

```java
totalSum += sum;
```

Which of these are true?

- [x] Two threads can add together, and one addition is lost
- [ ] The `join` calls prevent lost additions
- [ ] Declaring `totalSum` as `volatile` repairs it
- [x] Doing the addition under one shared lock repairs it

- The line is a read, an add and a write.
- `join` only waits for a thread to end.
- `volatile` does not make the three steps atomic.
:::

:::

:::problem id=ps8-singleton title="One configuration object" source="materials/sessions/ps-08.pptx" kind=exercise solution_origin=derived
- **A singleton** is a class that should have exactly one instance in the whole program.
- `AppConfig` holds the settings of a program, so it is a singleton.
- It is **lazy**: it creates the instance only on the first call to `getInstance`.
- Two threads may call `getInstance` at the same time.

```java
class AppConfig {
    private static AppConfig instance = null;

    private AppConfig() { }

    public static AppConfig getInstance() {
        if (instance == null)
            instance = new AppConfig();
        return instance;
    }
}
```

:::check id=ps8-singleton-q1
Two threads call `AppConfig.getInstance()` at the same time, and `instance` is still `null`. What can go wrong?

- [ ] The second thread waits forever for the first one to finish
- [ ] The field `instance` ends up holding both objects
- [x] Both threads see `instance == null`, so each builds its own object
- [ ] Nothing, because the check and the assignment run as one step

- **What goes wrong:** both threads can pass the `if` before either one assigns the field, so both create an object.
- **The result:** the field keeps one of the two objects. The other thread already returned its own object, so the program has two "single" instances.
- **The name of this pattern:** a check-then-act race.
:::

:::check id=ps8-singleton-q2
The first fix makes the whole getter `synchronized`.

```java
class SyncConfig {
    private static SyncConfig instance = null;

    private SyncConfig() { }

    public static synchronized SyncConfig getInstance() {
        if (instance == null)
            instance = new SyncConfig();
        return instance;
    }
}
```

Which claims about `SyncConfig` are true?

- [ ] After the instance exists, later calls skip the lock
- [x] The check and the construction are one critical section, so only one instance is ever built
- [ ] Two threads can still both see `null` and build two objects
- [x] Every later call still takes the lock, only to read a field that no longer changes

- **The race is gone:** a second thread cannot run the `if` until the first one has left the method, and by then `instance` is set.
- **The cost:** `synchronized` is part of the method, so every call takes the lock, forever.
- **This cost is about speed, not safety.** The class is correct, only slower than it has to be.
:::

:::

:::problem id=dolav-ps8-withdraw title="A gift card that goes below zero" source="materials/sessions/ps-08-dolav.pptx" kind=exercise solution_origin=derived
- A gift card starts with 100. Two cash registers are two threads, and each one tries to charge 80 to the same card.
- `compareAndSet(old, next)` writes `next` only if the value is still `old`, in one atomic step.

```java
class GiftCard {
    private final AtomicInteger balance = new AtomicInteger(100);

    public boolean charge(int amount) {
        if (balance.get() < amount)
            return false;
        int old;
        do {
            old = balance.get();
        } while (!balance.compareAndSet(old, old - amount));
        return true;
    }
}
```

:::check id=dolav-ps8-withdraw-q1
Both registers call `charge(80)` at the same time. Which final balances are possible?

- [x] 20
- [x] -60
- [ ] 100
- [ ] 60

- **20:** one register finishes before the other one checks. The second sees 20 and gets `false`.
- **-60:** both pass the `if` while the balance is 100. One sets 20. The other then reads 20 and sets -60.
- **Never 100 or 60:** the first register to check always sees 100, so at least one charge of 80 goes through.
:::

:::check id=dolav-ps8-withdraw-q2
What repairs `charge`, with no lock?

- [ ] Checking the balance twice before the loop
- [x] Checking the balance inside the loop, on the value just read
- [ ] Checking the balance after the loop, and returning `false` if it is negative

- **Inside the loop,** the value that was checked is the same value that `compareAndSet` compares. If it changed, the round fails and the check runs again.
- **Before the loop,** any number of checks can become outdated before the update.
- **After the loop,** the money is already gone, and another thread may have seen the negative balance.
:::
:::

:::problem id=dolav-ps8-two-atomics title="Moving players between two teams" source="materials/sessions/ps-08-dolav.pptx" kind=exercise solution_origin=derived
- A game has 10 players: 10 on the red team, and 0 on the blue team.
- `incrementAndGet` and `decrementAndGet` each change one number in one atomic step.

```java
class Teams {
    private final AtomicInteger red = new AtomicInteger(10);
    private final AtomicInteger blue = new AtomicInteger(0);

    public void moveOne() {
        red.decrementAndGet();
        blue.incrementAndGet();
    }

    public int total() { return red.get() + blue.get(); }
}
```

:::check id=dolav-ps8-two-atomics-q1
One thread calls `moveOne()` once, while another thread calls `total()` once. What can `total()` return?

- [x] 9
- [x] 10
- [x] 11
- [ ] 8

- **9:** `total` runs after the red team lost a player and before the blue team got one.
- **10:** `total` runs entirely before or after the move.
- **11:** `total` reads red as 10, then the whole move happens, and then it reads blue as 1.
- **Not 8:** only one player moves, so the sum is off by at most one.
:::

:::check id=dolav-ps8-two-atomics-q2
Which change makes `total()` always return 10, without a lock?

- [ ] Making both fields `volatile`
- [ ] Reading blue before red in `total`
- [x] Keeping both numbers in one immutable object, replaced by a single `compareAndSet`

- **One object, one step:** a reader gets either the old pair or the new pair, never half of each.
- **`volatile`** makes each write visible, but the move is still two separate steps.
- **Changing the order of reading** only changes which wrong sums are possible.
:::
:::

:::problem id=ps10-lock-guard title="A lock in C++" source="materials/sessions/ps-10.pptx" kind=exercise solution_origin=derived
- This Java program prints a task's id while holding a shared lock, on a worker thread, and waits for that thread.
- The exercise translates it into C++.

```java
class Task implements Runnable {
    private final int taskId;
    private final Object mutex;          // shared by all the tasks

    Task(int taskId, Object mutex) { this.taskId = taskId; this.mutex = mutex; }

    public void run() {
        synchronized (mutex) {
            System.out.println(taskId);
        }
    }
}

// in main:
Object mutex = new Object();
Task task1 = new Task(1, mutex);
Thread th1 = new Thread(task1);
th1.start();
th1.join();
```

The C++ class. Its `run` and the C++ `main` are what the questions ask about.

```cpp
class Task {
    int taskId;
    std::mutex& mutex;       // shared by all the tasks
public:
    Task(int id, std::mutex& m) : taskId(id), mutex(m) { }
    void run();
};
```

:::check id=ps10-lock-guard-q1
Every task locks before printing. Why must all tasks use the **same** mutex?

- [ ] So that only one thread is ever created
- [x] A lock only blocks threads that want that same lock
- [ ] So that the mutex unlocks by itself

- If each call made its own mutex, nobody would ever wait.
- A guard object locks when created and unlocks when it leaves scope, like `synchronized` in Java.
:::

:::check id=ps10-lock-guard-q2
`main` creates one task and wants it to run on a new thread. What must `main` do to be sure the task finished before it returns?

- [ ] Call `run` directly
- [ ] Start a thread and detach it
- [x] Start a thread and join it

- Calling `run` directly creates no new thread.
- A detached thread runs on its own, so `main` may end first.
- `join` waits, like in Java.
:::

:::

:::problem id=prac-sync-immutable title="An immutable vote tally" source="materials/lectures/lecture-08-concurrency.pptx" kind=exercise solution_origin=derived
- A `Tally` holds the number of votes for one candidate. The number is never negative.
- A `Tally` never changes after it is built. `plus` returns a new object instead.

```java
final class Tally {
    private final int votes;

    Tally(int votes) {
        if (votes < 0) throw new IllegalArgumentException("negative");
        this.votes = votes;
    }

    public int get() { return votes; }
    public Tally plus(int n) { return new Tally(votes + n); }   // a new object
}
```

:::check id=prac-sync-immutable-q1
A teammate suggests four changes to `Tally`. Which break the rules of an immutable class?

- [x] Add a method that sets the votes back to 0
- [ ] Add a method that only asks whether votes is 0
- [x] Allow other classes to extend `Tally`
- [x] Add a list of voters, with a getter returning the list itself

- State must never change after the constructor.
- A subclass could add state that changes.
- A `final` field does not stop callers from changing the list.
- A method that only reads is harmless.
:::

:::check id=prac-sync-immutable-q2
What does this print?

```java
Tally t = new Tally(10);
t.plus(5);
System.out.println(t.get());
```

- [ ] 15
- [ ] 5
- [x] 10
- [ ] It does not compile

- `t.plus(5)` builds a new `Tally` holding 15, and the line throws it away.
- `t` still refers to the old object, holding 10.
- **Fix:** `t = t.plus(5);`. With an immutable object you must use the returned copy.
:::
:::

:::problem id=prac-sync-protocols title="Locks for a parking garage" source="materials/lectures/lecture-08-concurrency.pptx" kind=exercise solution_origin=derived
Two protocols for using locks in a class:

- **Protocol A, full synchronization:** every access to a field, reading or writing, holds the lock on `this`.
- **Protocol B, partial synchronization:** methods that touch different fields use different locks.

This `Garage` counts cars and bikes. It uses protocol B.

```java
class Garage {
    private int cars = 0, bikes = 0;
    private final Object carLock = new Object(), bikeLock = new Object();

    public void carIn()    { synchronized (carLock)  { cars++; } }
    public void carOut()   { synchronized (carLock)  { cars--; } }
    public int  getCars()  { synchronized (carLock)  { return cars; } }

    public void bikeIn()   { synchronized (bikeLock) { bikes++; } }
    public int  getBikes() { synchronized (bikeLock) { return bikes; } }
}
```

:::check id=prac-sync-protocols-q1
Thread T1 is in the middle of `g.carIn()`. Which calls by thread T2, on the same `g`, have to wait for T1?

- [ ] `g.bikeIn()`
- [x] `g.getCars()`
- [ ] `g.getBikes()`
- [x] `g.carOut()`

- **Same field, same lock:** `carIn`, `carOut`, and `getCars` all need `carLock`, so only one of them runs at a time.
- **Different field, different lock:** the bike methods need `bikeLock`, which T1 does not hold.
- **With protocol A,** one lock on `this`, all four calls would wait.
:::

:::check id=prac-sync-protocols-q2
A teammate adds this method to `Garage`.

```java
public void bikeOut() { synchronized (carLock) { bikes--; } }
```

What is wrong with it?

- [ ] Nothing. Any lock gives mutual exclusion, so `bikes` is protected
- [ ] `bikeOut` and `carIn` can now block each other forever
- [x] `bikeOut` and `bikeIn` hold different locks, so both can change `bikes` at the same time
- [ ] `bikes` must also be declared `volatile`

- **Every access to a field must hold that field's lock.** `bikes` belongs to `bikeLock`.
- **A lock keeps out only threads that want the same lock.** `bikeIn` holds `bikeLock` and `bikeOut` holds `carLock`, so `bikes++` and `bikes--` can interleave and one update is lost.
- **A second cost:** `bikeOut` now also waits for the car methods, for no reason.
:::
:::

:::problem id=prac-sync-add-if-absent title="Calling the next patient" source="materials/notes/lecture-notes.pdf" kind=exercise solution_origin=derived
- Java's `Vector` is thread-safe: each of its methods is `synchronized`, so it locks the vector itself.
- A clinic keeps its waiting patients in one `Vector`. Every `Nurse` gets the **same** vector.
- `remove(0)` removes and returns the first item. On an empty vector it throws an exception.

```java
class Nurse {
    private final Vector<String> patients;      // shared by all the nurses

    Nurse(Vector<String> patients) { this.patients = patients; }

    public String callNext() {
        if (patients.isEmpty())
            return null;                        // nobody is waiting
        return patients.remove(0);
    }
}
```

Exactly one patient is waiting. Thread T1 runs `nurse1.callNext()` and thread T2 runs `nurse2.callNext()`.

:::check id=prac-sync-add-if-absent-q1
What can happen?

- [ ] Nothing can go wrong, because `isEmpty` and `remove` are both synchronized
- [ ] Both nurses get the same patient
- [x] Both threads see a vector that is not empty, and the second `remove(0)` throws an exception
- [ ] One thread waits forever for the other

- **Each call is safe by itself,** but the lock on the vector is released between `isEmpty` and `remove`.
- **Both threads can run `isEmpty` while the patient is still there.** Then the first `remove(0)` takes the patient, and the second one finds an empty vector.
- **`remove` is synchronized,** so the same patient is never returned twice.
:::

:::check id=prac-sync-add-if-absent-q2
Which change makes `callNext` correct?

- [ ] Make `callNext` a `synchronized` method of `Nurse`
- [x] Hold the vector's lock around the check and the removal
- [ ] Declare the field `patients` as `volatile`
- [ ] Check `isEmpty` a second time before removing

- The vector's own methods lock the vector, so take that lock.
- Each nurse locking itself means two different locks.
- A second check only makes the gap smaller.
:::

:::

:::problem id=exam-20b-q2 title="Ordering threads with atomic variables" source="materials/exams/exam-2020-b.pdf" kind=exam solution_origin=source
This question synchronizes threads with atomic variables only: no `synchronized` and no semaphores.

- **`compareAndSet(expected, update)`** is atomic. It writes `update` only if the value is still `expected`, and returns whether it did.
- **`set(v)`** writes `v`, and `get()` reads the value.
- Two threads, `t1` and `t2`, are started by `main`. The `run` of each one calls `f()`.

```java
// t1                      // t2
void run() {               void run() {
    f();                       f();
}                          }
```

:::check id=exam-20b-q2-q1
`t1` must finish `f()` before `t2` starts its `f()`. They share one `AtomicBoolean s`, which starts as `false`.

`t1` sets `s` to `true` {{=after f() ends|before f() starts}}.

`t2` {{=spins until s is true|runs f() at once|sets s and continues}}, and only then calls `f()`.

- Here `true` means "t1 has finished".
- Setting it early would let `t2` start too soon.
:::

:::check id=exam-20b-q2-q2
Three threads loop forever: `t1` runs block `A`, `t2` runs `B`, `t3` runs `C`. The order must be `A` once, `B` any number of times, then `C` once, again and again.

The solution uses two atomic flags used like locks: one guards `A`, the other is shared by `B` and `C`.

After `A`, `t1` frees {{=the B and C flag|its own flag}}.

After `B`, `t2` frees {{=the B and C flag|the A flag}}.

After `C`, `t3` frees {{=the A flag|the B and C flag}}.

- Each block passes the turn to whoever may run next.
- After `B`, either `B` or `C` may follow.
- After `C`, only `A` may follow.
:::

:::

:::problem id=exam-24c-q2 title="A set as a linked list" source="materials/exams/exam-2024-c.pdf" kind=exam solution_origin=source
The class `SetImpl` keeps the elements of a set in a linked list. It has no synchronization at all.

- **`add`** walks to the end of the list. It adds a new link only if the element is not there yet.
- **`clone`** builds a new set with new links that hold the same elements.

```java
public interface Set<T> {
    boolean contains(T obj);
    void add(T obj);
    Set<T> clone();
}

class SetImpl<T> implements Set<T> {
    private volatile Link<T> head;

    SetImpl() { head = null; }
    SetImpl(Link<T> head) { this.head = head; }

    public boolean contains(T obj) {
        if (head == null) return false;
        else return contains(head, obj);
    }
    private boolean contains(Link<T> curr, T obj) {
        if (curr.data.equals(obj)) return true;
        if (curr.next == null) return false;
        return contains(curr.next, obj);
    }

    public void add(T obj) {
        if (head == null) head = new Link<T>(obj, null);
        else add(head, obj);
    }
    private void add(Link<T> curr, T obj) {
        if (curr.data.equals(obj)) return;
        if (curr.next == null) curr.next = new Link<T>(obj, null);
        else add(curr.next, obj);
    }

    public Set<T> clone() {
        if (head == null) return new SetImpl<T>();
        Link<T> thisLink = head;
        Link<T> copyLink = new Link<T>(thisLink.data, null);
        Set<T> ret = new SetImpl<T>(copyLink);
        while (thisLink.next != null) {
            copyLink.next = new Link<T>(thisLink.next.data, null);
            thisLink = thisLink.next;
            copyLink = copyLink.next;
        }
        return ret;
    }

    private static final class Link<T> {
        public T data;
        public Link<T> next;
        Link(T data, Link<T> next) { this.data = data; this.next = next; }
    }
}
```

:::check id=exam-24c-q2-q1
What has to be done so that `SetImpl` is safe and correct with many threads?

- [ ] Nothing. `head` is `volatile`, so every thread sees the newest list
- [ ] Add `synchronized` only to `add`, because the other methods only read
- [x] Add `synchronized`, on `this`, to every public method
- [ ] Declare the field `next` of `Link` as `volatile` too

- **The official answer:** synchronize on `this` in all the public methods. This is full synchronization.
- **Why it is needed:** two threads call `add` on an empty set. Both see `head == null`, and both assign `head`. One element is overwritten and lost.
- **`volatile` gives visibility.** It does not make the check and the assignment one action.
- **Reads take the lock too,** so that no method walks the list in the middle of an `add`.
:::

:::check id=exam-24c-q2-q2
Now `SetImpl` must be **immutable**. A helper `clone(item)` returns a copy that also holds `item`.

The new `add` returns {{=a new set holding the item|this same set|an empty set}}.

The set it was called on is {{=not changed|one element bigger}}, so the caller must {{=use the returned set|lock the old set}}.

- An immutable object never changes. Commands return a new object.
:::

:::

To sum up, there are three ways to keep a concurrent run safe and correct: avoid shared changing state (immutable objects, copies merged at the end), lock it (`synchronized`, with protocols A, B, and C), or let threads work and retry when a change is detected (the versioned iterator, and the compare-and-swap loop).

- **Next:** [Waiting for a condition](topic:waiting) handles operations that cannot run yet: how a thread waits until another thread changes the object.
