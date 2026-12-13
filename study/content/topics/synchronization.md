---
id: synchronization
title: Synchronization
blurb: "Immutable objects, locks and their protocols, visibility, thread-safe class patterns, and lock-free compare-and-set."
sources:
  - "materials/notes/lecture-notes.docx.pdf"
  - "materials/lectures/Chapter 8 - Concurrency.pptx"
  - "materials/sessions/PS6-2026-1.pptx"
  - "materials/sessions/spl_ps6_dolav.pptx"
  - "materials/sessions/spl_ps7_dolav.pptx"
  - "materials/sessions/SPL_PS8.pptx"
  - "materials/sessions/SPL_PS10.pptx"
  - "materials/exams/15-a.pdf"
  - "materials/exams/15-a-solution.pdf"
  - "materials/exams/17-a.pdf"
  - "materials/exams/17-a-solution.pdf"
  - "materials/exams/17-b.pdf"
  - "materials/exams/17-b-solution.pdf"
  - "materials/exams/20-b.pdf"
  - "materials/exams/20-b-solution.pdf"
  - "materials/exams/24-c.pdf"
  - "materials/exams/24-c-solution.pdf"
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

:::definition id=def-critical-section title="Critical section and mutual exclusion" source="materials/lectures/Chapter 8 - Concurrency.pptx"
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
- **Checking for `null` twice,** once before taking the lock and once inside it, tries to skip the lock on later calls. The session's answer is that it does not solve the problem, because of Java's optimizations.
- **A holder class:** the session's solution.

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

**Set a link only if it is still empty.** Exam solutions often use one `compareAndSet(null, ...)` with no loop. Here `left` is an `AtomicReference` to the left child of a tree node:

```java
if (!left.compareAndSet(null, new Node<>(data)))   // another thread filled it first
    left.get().insert(data);                       // so go on from the node that is there
```

A plain `if (left == null) left = new Node<>(data);` is a check-then-act race: two threads can both see `null`, and one new node overwrites the other.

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

:::problem id=dolav-ps7-ready-flag title="A heater that should stop" source="materials/sessions/spl_ps7_dolav.pptx" kind=exercise solution_origin=derived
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

:::check id=dolav-ps7-ready-flag-q3
`running` is `volatile`, as in `static volatile boolean running = true;`.

A write to a `volatile` variable happens-before every {{=later read of that same variable|read of any other variable|earlier read of that same variable}}.

Main writes `target` {{=before|after}} it writes `running`, so a heater that reads `running` as `false` is sure to see `target` as {{=21|0|0 or 21}}.

- **Happens-before** means the earlier action, and everything its thread did before it, is visible to the later action.
- **The order in main matters:** if main wrote `running = false` first and `target = 21` second, the heater could still print 0.
:::

:::check id=dolav-ps7-ready-flag-q4
A new version starts **two** heater threads. Each one runs this loop, on a new field declared `static volatile int cycles = 0;`.

```java
while (running) { cycles = cycles + 1; }
```

After both heaters end, does `cycles` hold the exact number of rounds the two loops made?

- [ ] Yes. Every read and write of `cycles` goes to memory, so no round is lost
- [ ] No. `volatile` has an effect only on `boolean` fields
- [x] No. Each round is still a read, an add, and a write, so two threads can read the same value and one round is lost

- **`volatile` gives visibility, not mutual exclusion.** Two heaters can both read 7 and both write 8.
- **To count exactly,** do the three steps as one action: inside one `synchronized` block, or with an `AtomicInteger`.
:::
:::

:::problem id=ps6-average-safe title="A parallel average" source="materials/sessions/PS6-2026-1.pptx" kind=exercise solution_origin=derived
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
A teammate "simplifies" the code: the array `partialSums` is replaced by one shared field.

```java
class Stats2 {
    static long totalSum = 0;                    // shared by all the threads

    public static double arrAverage(int[] data, int numThreads) throws InterruptedException {
        Thread[] threads = new Thread[numThreads];
        int chunkSize = data.length / numThreads;

        for (int i = 0; i < numThreads; i++) {
            int start = i * chunkSize;
            int end = (i == numThreads - 1) ? data.length : start + chunkSize;
            threads[i] = new Thread(() -> {
                long sum = 0;
                for (int j = start; j < end; j++) sum += data[j];
                totalSum += sum;
            });
            threads[i].start();
        }

        for (Thread t : threads) t.join();
        return totalSum / (double) data.length;
    }
}
```

Which of these are true about `Stats2`?

- [x] Two threads can run `totalSum += sum` together, and one of the additions is lost
- [ ] The `join` calls prevent that, because they keep the threads apart
- [ ] Declaring `totalSum` as `volatile` repairs it
- [x] Putting `totalSum += sum` inside a `synchronized` block on one lock object that all the threads share repairs it

- **`totalSum += sum` is a read, an add, and a write.** Two threads can read the same `totalSum`, and then one addition overwrites the other.
- **`join` only waits for a thread to end.** It does nothing while the threads run.
- **`volatile` gives visibility.** It does not make a read-modify-write atomic.
- **One shared lock** makes the three steps a critical section.
:::

:::check id=ps6-average-safe-q3
The version with the shared field does this in every thread:

```java
totalSum += sum;      // totalSum is a static long, shared by all the threads, and starts at 0
```

It runs with `data = {4, 8, 6, 2}` and two threads, so the first thread's `sum` is 12 and the second's is 8.

With no lost addition, `totalSum` ends as {{=20|12|8}} and the average is {{=5.0|2.0|3.0}}.

Now both threads read `totalSum` as 0, and the second thread stores its result last. Then `totalSum` ends as {{=8|12|20}}, and the average is {{=2.0|3.0|5.0}}.

- **No loss:** 12 + 8 = 20, and 20 / 4 = 5.0.
- **Lost addition:** the first thread stores 0 + 12, then the second stores 0 + 8 over it. The 12 is gone, and 8 / 4 = 2.0.
:::

:::

:::problem id=ps8-singleton title="One configuration object" source="materials/sessions/SPL_PS8.pptx" kind=exercise solution_origin=derived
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

:::check id=ps8-singleton-q3
The second fix uses a **holder class**: a small nested class whose only job is to hold the instance in a static field.

```java
class HolderConfig {
    private HolderConfig() { }

    private static class Holder {
        static final HolderConfig INSTANCE = new HolderConfig();
    }

    public static HolderConfig getInstance() {
        return Holder.INSTANCE;
    }
}
```

The JVM initializes a class the first time it is used. So `Holder` is initialized {{=at the first call to getInstance|when the program starts|on every call to getInstance}}.

The JVM runs that initialization {{=exactly once|once per thread|once per call}}, and `getInstance` reads the field {{=with no lock of its own|inside a synchronized block|after a join}}.

- **The JVM initializes a class once, and fully, before any thread can use it.** It does the locking for you.
- **So `INSTANCE` is built once,** and every thread sees it.
- **Still lazy:** nothing touches `Holder` until the first `getInstance`.
:::

:::check id=ps8-singleton-q4
A third version is **eager**: the singleton class itself holds the instance in a static field that is filled in when the class is initialized.

```java
class EagerConfig {
    private static final EagerConfig INSTANCE = new EagerConfig();

    private EagerConfig() { }

    public static EagerConfig getInstance() { return INSTANCE; }
}
```

Which claims about `EagerConfig` are true?

- [x] It is safe with no lock, because the JVM builds `INSTANCE` once when the class is initialized
- [ ] It has a check-then-act race on the field `INSTANCE`
- [ ] Each call to `getInstance` builds a new object
- [x] The instance is built when the class is initialized, even if `getInstance` is never called

- **No race:** `getInstance` has no check and no assignment. It only reads a `final` field that the JVM filled in once.
- **The difference from the holder class:** the eager version builds the instance as soon as `EagerConfig` itself is initialized. The holder version waits for the first `getInstance`.
:::

:::

:::problem id=ps10-lock-guard title="A lock in C++" source="materials/sessions/SPL_PS10.pptx" kind=exercise solution_origin=derived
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
`Task::run` must print `taskId` while it holds the shared `mutex`, and release the mutex when it is done. Which body does that?

- [ ] `mutex.lock(); std::cout << taskId << std::endl;`
- [ ] `std::mutex local; std::lock_guard<std::mutex> guard(local); std::cout << taskId << std::endl;`
- [x] `std::lock_guard<std::mutex> guard(mutex); std::cout << taskId << std::endl;`

- **`std::lock_guard<std::mutex> guard(mutex);`** locks the mutex when `guard` is created, and unlocks it when `guard` leaves scope. It is the C++ form of `synchronized (mutex)`.
- **`mutex.lock()` with no `unlock`** leaves the mutex locked forever, so the next task never gets in.
- **A guard on `local`** locks a new mutex in every call. No two tasks share it, so it keeps nobody out.
:::

:::check id=ps10-lock-guard-q2
The C++ `main` starts like this.

```cpp
int main() {
    std::mutex mutex;
    Task task1(1, mutex);
    // missing: run task1.run() on a new thread, and wait for it
    return 0;
}
```

Which lines replace the comment?

- [ ] `task1.run();`
- [ ] `std::thread th1(&Task::run, &task1); th1.detach();`
- [x] `std::thread th1(&Task::run, &task1); th1.join();`

- **`std::thread th1(&Task::run, &task1);`** starts a new thread that runs `task1.run()`. It is the C++ form of `new Thread(task1)` plus `start()`.
- **`th1.join()`** waits until `run` returns, like Java's `join`.
- **`task1.run()` alone** runs on the main thread. No thread is created.
- **`detach`** lets the thread run on its own and does not wait, so `main` may return before the id is printed.
:::

:::check id=ps10-lock-guard-q3
In this `main`, neither `th1.join()` nor `th1.detach()` is called.

```cpp
int main() {
    std::mutex mutex;
    Task task1(1, mutex);
    std::thread th1(&Task::run, &task1);
    return 0;
}
```

When `main` returns, the destructor of `th1` runs while the thread is still {{=joinable|blocked|detached}}, so the program calls {{=std::terminate|th1.join|th1.detach}}.

- **Joinable** means that neither `join` nor `detach` was called on the `std::thread` object.
- **Every `std::thread` must be joined or detached before its destructor runs.** Otherwise the program calls `std::terminate` and ends.
:::

:::check id=ps10-lock-guard-q4
This version of `run` skips tasks with a negative id.

```cpp
void Task::run() {
    std::lock_guard<std::mutex> guard(mutex);
    if (taskId < 0) return;                  // early return
    std::cout << taskId << std::endl;
}
```

Which of these are true?

- [ ] On the early return the mutex stays locked, so the next task blocks forever
- [x] The mutex is unlocked by the destructor of `guard`, when `guard` leaves the scope
- [ ] The code must call `guard.unlock()` before each `return`
- [x] The mutex is unlocked on the early return too

- **The unlock is in the destructor of `guard`,** and a destructor runs however the scope ends: at the closing brace, or at a `return`.
- **Nothing to remember:** `lock_guard` has no `unlock` method at all. This is RAII.
:::
:::

:::problem id=prac-sync-immutable title="An immutable vote tally" source="materials/lectures/Chapter 8 - Concurrency.pptx" kind=exercise solution_origin=derived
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
A teammate suggests four changes to `Tally`. Which of them break the rules of an immutable class?

- [x] Removing `final` from the field, and adding `public void reset() { votes = 0; }`
- [ ] Adding `public boolean isEmpty() { return votes == 0; }`
- [x] Removing `final` from the class
- [x] Adding a field `private final List<String> voters`, with a getter that returns `voters` itself

- **`reset` assigns a field** after the constructor ended, so another thread can see the object change.
- **Without `final` on the class,** a subclass can add a field that changes.
- **A `final` field always refers to the same list, but the list itself can change.** A caller who gets `voters` can add to it.
- **`isEmpty` only reads.** A query never harms immutability.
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

:::check id=prac-sync-immutable-q3
Two counting stations start from the same `Tally`. Each one adds its own ballots, on its own thread.

```java
class Station implements Runnable {
    Tally t;
    final int ballots;
    Station(Tally t, int ballots) { this.t = t; this.ballots = ballots; }
    public void run() { t = t.plus(ballots); }     // its own new Tally
}

Tally start = new Tally(100);
Station s1 = new Station(start, 30), s2 = new Station(start, 50);
// run s1 and s2 on two threads, then join both
```

After both joins, `s1.t.get()` is {{=130|180|100}} and `start.get()` is {{=100|180|130}}.

The merge `s1.t.get() + s2.t.get() - start.get()` gives {{=180|280|230}}.

- **Each station gets its own new copy,** built from the shared `start`: 130 for `s1` and 150 for `s2`.
- **`start` itself never changes,** so the two threads need no lock.
- **The merge** adds what each station contributed: 130 + 150 - 100 = 180.
:::
:::

:::problem id=prac-sync-protocols title="Locks for a parking garage" source="materials/lectures/Chapter 8 - Concurrency.pptx" kind=exercise solution_origin=derived
Three protocols for using locks in a class:

- **Protocol A, full synchronization:** every access to a field, reading or writing, holds the lock on `this`.
- **Protocol B, partial synchronization:** methods that touch different fields use different locks.
- **Protocol C:** one lock object stands for several objects that are used together.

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

:::check id=prac-sync-protocols-q3
A restaurant keeps two plain `ArrayList`s of guest names, `waiting` and `seated`. `seatNext` moves the first waiting guest to a table. `guests` counts everybody, and must never miss a guest who is in the middle of a move.

```java
Object tablesLock = new Object();

void seatNext() {
    synchronized (tablesLock) {
        seated.add(waiting.remove(0));
    }
}

int guests() {
    synchronized ({{=tablesLock|this|waiting}}) {
        return waiting.size() + seated.size();
    }
}
```

This is protocol {{=C|A|B}}: {{=one lock object stands for both lists|each list has its own lock|every list locks itself}}.

- **The move must look like one step:** a guest is never in neither list, and never in both.
- **So one lock covers both lists,** and every access to `waiting` or `seated` takes that same lock.
- **`guests` must use `tablesLock`,** because that is the lock `seatNext` holds during the move.
:::
:::

:::problem id=prac-sync-add-if-absent title="Calling the next patient" source="materials/notes/lecture-notes.docx.pdf" kind=exercise solution_origin=derived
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

- [ ] Declaring the method as `public synchronized String callNext()`
- [x] Putting the whole body of `callNext` inside `synchronized (patients) { ... }`
- [ ] Declaring the field `patients` as `volatile`
- [ ] Calling `patients.isEmpty()` a second time, right before the `remove`

- **`synchronized (patients)`** takes the same lock that the vector's own methods take. No `remove` from another thread can slip between the check and the action.
- **A `synchronized` method locks `this`,** the `Nurse`. T1 and T2 use two different nurses, so they hold two different locks.
- **`volatile`** is about visibility. It does not make two calls one action.
- **A second check** only makes the gap smaller. The lock is still released before the `remove`.
:::

:::check id=prac-sync-add-if-absent-q3
`callNext` is now fixed like this.

```java
public String callNext() {
    synchronized (patients) {
        if (patients.isEmpty())
            return null;
        return patients.remove(0);
    }
}
```

This is called {{=client-side locking|delegation|optimistic try and fail}}: the user of the class takes {{=the same lock that the class's own methods use|a private lock of its own|no lock at all}}.

It works only because every method of the vector locks {{=the vector object itself|the Nurse that called it|a hidden inner lock}}.

- **Client-side locking** means the client of a thread-safe class locks it from outside, to make several calls into one action.
- **It depends on knowing which lock the class uses.** If the vector used a hidden lock, `synchronized (patients)` would keep nobody out.
:::

:::check id=prac-sync-add-if-absent-q4
Two designs put `callNext` inside a class of its own.

```java
// design 1: inheritance
class WaitingList extends Vector<String> {
    public synchronized String callNext() {
        if (isEmpty()) return null;
        return remove(0);
    }
}

// design 2: delegation
class WaitingRoom {
    private final Vector<String> patients = new Vector<>();

    public synchronized void arrive(String name) { patients.add(name); }
    public synchronized String callNext() {
        if (patients.isEmpty()) return null;
        return patients.remove(0);
    }
}
```

Which of these are true?

- [ ] Design 1 is always safe, because both classes use the word `synchronized`
- [x] Design 1 is safe only if the methods of `Vector` lock `this`, which a parent class does not have to promise
- [ ] Design 2 is safe only if its callers also write `synchronized (patients)`
- [x] In design 2 no outside code can reach the inner vector, so every access goes through the lock of `WaitingRoom`

- **Inheritance** assumes the parent protects itself with the lock on `this`. If it used another lock, another thread's `remove` could run in the middle of `callNext`.
- **Delegation** keeps the inner vector private. The only way to it is through the `synchronized` methods of `WaitingRoom`, so one lock guards everything.
- **Callers cannot even name `patients`** in design 2, and they do not need to.
:::
:::

:::problem id=exam-20b-q2 title="Ordering threads with atomic variables" source="materials/exams/20-b.pdf" kind=exam solution_origin=source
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
Synchronize the two threads with one atomic variable, so that `t1` calls `f()` first and finishes it, and only then `t2` starts its `f()`.

```java
AtomicBoolean s = new AtomicBoolean(false);

// t1
void run() {
    f();
    s.{{=set(true)|set(false)|get()}};
}

// t2
void run() {
    while (!s.compareAndSet({{=true, false|false, true|false, false}})) ;
    f();
}
```

- **`s` means "t1 has finished `f`".** It starts as `false`.
- **`t2` spins** until its `compareAndSet(true, false)` succeeds, and that can happen only after `t1` ran `s.set(true)`.
- **With `false, true` or `false, false`,** the first try of `t2` would succeed at once, before `t1` finished.
:::

:::check id=exam-20b-q2-q2
Now there are three threads. Each one runs its own block of code in an endless loop: `t1` runs `A`, `t2` runs `B`, and `t3` runs `C`.

The required order, again and again: `A` once, then `B` any number of times, then `C` once. Each block runs from start to end with no other block in the middle.

Complete the solution, which uses exactly two atomic variables.

```java
AtomicBoolean s1 = new AtomicBoolean(false);
AtomicBoolean s2 = new AtomicBoolean(true);

// t1
while (true) {
    while (!s1.compareAndSet(false, true)) ;
    // block A
    {{=s2.set(false)|s1.set(false)|s2.set(true)}};
}

// t2
while (true) {
    while (!s2.compareAndSet(false, true)) ;
    // block B
    {{=s2.set(false)|s1.set(false)|s2.set(true)}};
}

// t3
while (true) {
    while (!s2.compareAndSet(false, true)) ;
    // block C
    {{=s1.set(false)|s2.set(false)|s1.set(true)}};
}
```

- **`false` means "free to take".** `s1` guards `A`. `s2` is shared by `B` and `C`.
- **At the start only `s1` is free,** so `A` runs first. When `A` ends, `t1` frees `s2`, and `s1` stays taken.
- **`t2` frees `s2` again after `B`,** so either `B` runs once more, or `t3` gets in. That is "any number of times".
- **`t3` does not free `s2`.** It frees `s1`, so the next block must be `A`.
:::

:::check id=exam-20b-q2-q3
Ben, a student, wants to add a link at the head of a linked list from many threads, with no `synchronized`, no semaphore, and no `compareAndSet`. `Thread.getCurrentThreadId()` stands for "the id of the thread that runs this line".

```java
class Link<T> {
    private T data;
    private Link<T> next;
    Link(Link<T> next, T data) { this.next = next; this.data = data; }
}

class MyLinkedList<T> {
    private Link<T> head = null;
    public void add(T data) { head = new Link<T>(head, data); }
}

class Task implements Runnable {
    private volatile MyLinkedList<Integer> lst;
    static public volatile int id;
    static public volatile boolean isBusy = false;

    Task(MyLinkedList<Integer> lst) { this.lst = lst; }

    public void run() {
        while (true) {
            if (!isBusy) {
                id = Thread.getCurrentThreadId();
                isBusy = true;
                if (id == Thread.getCurrentThreadId()) {
                    lst.add(1);
                    isBusy = false;
                    break;
                }
            }
        }
    }
}
```

Many threads run a `Task` on the same list. Can a link that a thread added be missing from the list at the end?

- [ ] No. `isBusy` is `volatile`, so only one thread at a time passes `if (!isBusy)`
- [ ] No. The check `id == Thread.getCurrentThreadId()` lets in only the last thread that wrote `id`
- [x] Yes. Two threads can both pass the two checks and run `lst.add(1)` together, and `add` is not protected
- [ ] Yes, but only because `head` is not `volatile`

- **The official scenario:** T1 passes `if (!isBusy)` and stops just before `id = ...`. T2 runs all the way to `lst.add(1)` and stops just before it. T1 continues: it writes its own id, passes the `id` check, and also reaches `lst.add(1)`.
- **Now both threads are about to run `add`.** Both can read the same `head`, and one new link overwrites the other.
- **`volatile` gives visibility only.** Reading `isBusy` and then writing it are two separate steps, so they are a check-then-act race.
:::

:::check id=exam-20b-q2-q4
Look at this loop. Every thread runs it once, and then ends. `Thread.getCurrentThreadId()` stands for "the id of the thread that runs this line".

```java
// shared by all the threads:
static volatile int id;
static volatile boolean isBusy = false;

// in each thread:
while (true) {
    if (!isBusy) {
        id = Thread.getCurrentThreadId();
        isBusy = true;
        if (id == Thread.getCurrentThreadId()) {
            // add a link to the shared list
            isBusy = false;
            break;
        }
    }
}
```

A **deadlock** is a state in which threads are Blocked, waiting for each other forever. Which claim is right?

- [ ] A deadlock is possible, because a thread that finds `isBusy` as `true` moves to Blocked
- [x] No deadlock is possible, because no thread ever moves to Blocked. But a thread can spin in the loop forever
- [ ] No deadlock is possible, and every thread is sure to leave the loop in the end
- [ ] A deadlock is possible, because two threads can each hold the other's `id`

- **No thread is ever Blocked here.** A thread that cannot get in just keeps looping, so by definition there is no deadlock.
- **The official scenario for spinning forever:** T1 runs up to and including `id = ...`, and stops. T2 runs the whole loop, up to and including `break`, and ends. T1 continues with `isBusy = true`, and then fails the check, because `id` now holds T2's id.
- **Nobody is left to write `isBusy = false`,** so T1 loops forever. The official solution calls this a livelock.
:::

:::

:::problem id=exam-24c-q2 title="A set as a linked list" source="materials/exams/24-c.pdf" kind=exam solution_origin=source
The class `SetImpl` keeps the elements of a set in a linked list. It has no synchronization at all.

- **`add`** walks to the end of the list. It adds a new link only if the element is not there yet.
- **`clone`** builds a new set with new links that hold the same elements.
- There is no method that removes an element.

```java
public interface Set<T> {
    boolean contains(T obj);
    void add(T obj);
    Iterator<T> iterator();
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

    public Iterator<T> iterator() {
        return new Iterator<T>() {
            private Link<T> next = head;
            public boolean hasNext() { return next != null; }
            public T next() { T ret = next.data; next = next.next; return ret; }
        };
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
Now write the class as an **immutable object**. The official solution adds a second `clone`:

- `clone(T item)` copies all the links, like `clone()`, and the copy also holds `item` if it was not there.

Complete the new `add`.

```java
public Set<T> add(T obj) {
    return {{=clone(obj)|this|new SetImpl<T>()}};
}
```

After a call to `add`, the set it was called on is {{=not changed|one element bigger|empty}}, so the caller must {{=use the set that add returns|lock the set before reading it|call clone() again}}.

- **A command of an immutable class does not change the object.** It returns a new object with the new value.
- **So `add` returns a `Set<T>`,** not `void`, and the interface is updated to match.
- **The official solution also notes** that the careful programmer declares the class `final`.
:::

:::check id=exam-24c-q2-q3
For a concurrent program, which version does the official solution recommend: the synchronized one, or the immutable one?

- [ ] The immutable one, because it needs no locks and a thread is never blocked
- [x] The synchronized one, because the immutable one copies the whole list on every `add`, and merging the copies later is hard
- [ ] The immutable one, because copying a list is cheaper than taking a lock
- [ ] Neither, because a linked list cannot be made correct for many threads

- **Immutable objects pay off when copying is cheap and merging is easy,** as with numbers and strings.
- **Here every `add` copies all the links.** And if two threads each add to their own copy, somebody has to merge the two sets afterward.
:::

:::check id=exam-24c-q2-q4
The synchronized `SetImpl`, with `synchronized` on every public method, gets a new method `printAll`. Here are two ways to write it.

```java
// version 1
public void printAll() {
    Iterator<T> it = iterator();
    while (it.hasNext())
        System.out.println(it.next());
}

// version 2
public void printAll() {
    Iterator<T> it = clone().iterator();
    while (it.hasNext())
        System.out.println(it.next());
}
```

Other threads may call `add` while `printAll` runs. Which of these are true, by the official solution?

- [x] Version 2 prints the set as it was at the start of the method
- [x] Version 1 may also print elements that were added during the walk
- [ ] Version 1 can fail when an element disappears between `hasNext` and `next`
- [x] Version 1 is the better choice here: no copy is made, and it has no real problem

- **Version 2 walks a snapshot.** Later `add` calls change the original, not the copy.
- **Version 1 walks the live list,** so a link that is added at the end during the walk may be printed too. The two versions can print different things.
- **Nothing can disappear,** because `SetImpl` has no method that removes an element.
- **So the official solution picks version 1:** it is more efficient, and it has no essential problem.
:::

:::

To sum up, there are three ways to keep a concurrent run safe and correct: avoid shared changing state (immutable objects, copies merged at the end), lock it (`synchronized`, with protocols A, B, and C), or let threads work and retry when a change is detected (the versioned iterator, and the compare-and-swap loop).

- **Next:** [Waiting and liveness](topic:waiting-and-liveness) handles operations that cannot run yet, and what happens when threads wait for each other forever.
