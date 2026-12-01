---
id: design-by-contract
title: Safety and correctness
blurb: "Which concurrent results are legal: invariants, preconditions, postconditions, safety, and correctness."
sources:
  - "materials/notes/lecture-notes.docx.pdf"
  - "materials/lectures/Chapter 8 - Concurrency.pptx"
  - "materials/lectures/Chapter 9 - Design by Contract.pptx"
  - "materials/sessions/PS6-2026-1.pptx"
  - "materials/sessions/spl_ps6_dolav.pptx"
  - "materials/sessions/raceConditionPS6animated.pptx"
  - "materials/sessions/SPL_PS5.pptx"
  - "materials/exams/16-a.pdf"
  - "materials/exams/16-a-solution.pdf"
  - "materials/exams/18-a.pdf"
  - "materials/exams/18-a-solution.pdf"
  - "materials/exams/19-a.pdf"
  - "materials/exams/19-a-solution.pdf"
  - "materials/exams/19-b.pdf"
  - "materials/exams/19-b-solution.pdf"
  - "materials/exams/24-a.pdf"
  - "materials/exams/24-a-solution.pdf"
---

A concurrent run of a program can produce many different results. This chapter asks which of them are legal, and gives formal definitions for the answer.

- **What can go wrong:** an even number that two threads advance, and the three results its schedules produce.
- **Safety:** the invariant, the precondition, and the postcondition of an interface, a contract that says what a legal state of an object is.
- **Correctness:** when a concurrent run is correct, compared with the serial runs of the same calls.

## What can go wrong

Take a program with two tasks. A task is a `Runnable` whose `run` method prints one word: one task prints `Hello`, the other prints `Goodbye`. Each task runs on its own thread. A concurrent run of the two tasks can produce many outputs.

```text
Hello Goodbye
Goodbye Hello
HelGoodbyelo
...

```

Which results are legal? Can different levels of wrong results be told apart? How can that be defined formally?

**Another example:** a program that defines an even number, and two tasks on it, each of which advances it by 2.

```java
class Even {
    int val;
    Even(int val) { this.val = val; }
    public int get() { return val; }
    public void next() { val++; val++; }
}

class NextTask implements Runnable {
    private Even e;
    NextTask(Even e) { this.e = e; }
    public void run() { e.next(); }
}

class Test {
    public static void main(String[] args) {
        Even e = new Even(0);
        new Thread(new NextTask(e)).start();
        new Thread(new NextTask(e)).start();
    }
}

```

How many atomic operations does the `run` method of each of the two threads have, that is, how many atomic operations are there in `Even`'s `next` method? `val++` is translated into three atomic operations (with the field `val` at address 100):

```text
read 100,R1
inc R1
write R1, 100

```

So `next` has six atomic operations, and between any two atomic operations, the run may move from one thread to the other.

Here are three possible schedules. In each table, `R1` is the register of the thread that runs the step, and `val` is the value in memory after the step.

**Schedule 1: T1 runs all six operations, then T2 runs all six.** No interleaving at all: T1 takes `val` from 0 to 2, and T2 from 2 to 4. **Result: 4.**

**Schedule 2: the threads swap in the middle of `next`.**

| Step | Thread | Operation | R1 | `val` |
| --- | --- | --- | --- | --- |
| 1–3 | T1 | first `val++` | 1 | 1 |
| 4–6 | T2 | first `val++` | 2 | 2 |
| 7 | T1 | `read 100,R1` | 2 | 2 |
| 8 | T2 | `read 100,R1` | 2 | 2 |
| 9–10 | T1 | `inc`, `write` | 3 | 3 |
| 11–12 | T2 | `inc`, `write` | 3 | 3 |

Both threads read 2 in steps 7 and 8, so both write 3. **Result: 3**, an odd number.

**Schedule 3: the threads alternate one operation at a time.**

| Step | Thread | Operation | R1 | `val` |
| --- | --- | --- | --- | --- |
| 1 | T1 | `read 100,R1` | 0 | 0 |
| 2 | T2 | `read 100,R1` | 0 | 0 |
| 3–4 | T1 | `inc`, `write` | 1 | 1 |
| 5–6 | T2 | `inc`, `write` | 1 | 1 |
| 7 | T1 | `read 100,R1` | 1 | 1 |
| 8 | T2 | `read 100,R1` | 1 | 1 |
| 9–10 | T1 | `inc`, `write` | 2 | 2 |
| 11–12 | T2 | `inc`, `write` | 2 | 2 |

Each thread overwrote the other's work twice. **Result: 2.**

So there are three different results: 2, 3, and 4. Which of them are correct? It looks like only 4, but why? That has to be defined. And can different levels of error be told apart in the results 2 and 3? Why, and how is that defined?

### A race condition

A **race condition** (מרוץ) happens when several threads access the same data at the same time, at least one of them writes it, and the result depends on how their steps happen to interleave.

```java
public void increment() { count++; }

```

- **`count++` is not one step.** It is a read-modify-write made of three steps: read the value, add 1, and write the new value back.
- **The lost update:** if two threads both read 0, both compute 1 and both write 1, so one of the two increments is lost.

![Two threads both read 0, both add 1, and both write 1, so one increment is lost](../../web/public/figures/race-interleaving.svg)

:::problem id=worked-counter-race title="An interleaving that loses an update" source="materials/sessions/PS6-2026-1.pptx" kind=worked solution_origin=source
Show an interleaving in which two calls to `increment()` lose an update.

```java
public void increment() {
    int tmp = count;   // read
    tmp = tmp + 1;     // add
    count = tmp;       // write
}

```

:::solution

1. Thread t1 reads `count` (0).
2. Thread t2 reads `count` (0).
3. Thread t1 computes `tmp = 1` and writes `count` (1).
4. Thread t2 computes `tmp = 1` and writes `count` (1).

- At the end, `count` holds 1, but any serial order of the two calls gives 2.
- If the three steps ran as one, with no thread in between, this interleaving couldn't happen.
:::
:::

The fix is to make the three steps run as one, so no other thread can slip in between them.

The tools for that, locks among them, are the subject of [Synchronization](topic:synchronization).

## Safety of an object

**The goal:** to describe formally the problems in scenarios such as advancing an even number from 0 to 3. Define the idea of a "preserved property", the invariant, and of "preconditions" and "postconditions".

### What a contract is for

To say that a run is wrong, we first need to say what "right" means, before we look at any run. A **contract** is that statement: a short, precise description of a class and its methods, made of three kinds of clause.

- **The invariant** says what is true about an object whenever none of its methods is running.
- **A precondition** says what must be true before a method is called. The caller has to make it true.
- **A postcondition** says what will be true when the method returns. The method has to make it true.

A vending machine works the same way. The precondition of "buy" is that you inserted enough money and the item is in stock. The postcondition is that you get the item and the right change. The invariant is that the stock count is never negative. If you did not pay enough and got nothing, the fault is yours. If you paid enough and got nothing, the machine is at fault.

**Do we really write these in code?** In this course they are comments, tagged `@INV`, `@PRE`, and `@POST`. Java does not read them, so the compiler and the running program ignore them. The tags are this course's notation, not a language feature. A few languages and tools check contracts automatically (Eiffel, and the JML tool for Java), but ordinary Java does not.

**Then why write them?** There are three reasons:

1. **For the caller:** the preconditions are a list of what you must check before you call. If you break one, the bug is yours.
2. **For the implementer:** the invariant and the postconditions are a list of what your code must deliver. If one fails, the bug is in the class.
3. **For concurrency:** a run is wrong only if it breaks something. Once the invariant is written down, "this run reached 3" is no longer an opinion: `get() % 2 == 0` is false. The definitions of safety and correctness later in this chapter are built on these clauses.

**How does a comment become real code?** You can turn a clause into a check that runs. A precondition on a parameter becomes an exception. A postcondition or an invariant becomes an assertion that runs while you test:

```java
public void push(T obj) {
    // @PRE: obj != null
    if (obj == null) throw new IllegalArgumentException("obj must not be null");
    // ...
}

// In class Even:
// @INV:  get() % 2 == 0
// @PRE:  none
// @POST: get() == @PRE(get()) + 2
public void next() {
    int before = val;
    val += 2;
    assert val == before + 2;   // the postcondition
    assert val % 2 == 0;        // the invariant
}
```

Java's `assert` is off unless you start the program with `java -ea`. So assertions find bugs while you test, but they do not protect a program that runs without that flag. An exception, as in `push`, stays on. None of these checks make `next` thread-safe: two threads can still interleave. They only tell you when a run broke the contract.

**Will we learn how to make the code obey its contract?** Yes. This chapter defines what a legal state is, and how to recognize an illegal one. [Synchronization](topic:synchronization) and [Waiting and liveness](topic:waiting-and-liveness) show the tools (locks, `wait`, and `notify`) that make the steps of a method run as one, so that no other thread can see an object in the middle of an update.

**An invariant may be false inside a method.** After the first `val++` in `next`, `val` is odd. With one thread that is fine: nobody looks until `next` returns, and by then `val` is even again. With two threads, another thread may read or write in the middle. That is exactly how Schedule 2 above reached 3.

### The three clauses

**The invariant** (אינווריאנטה). Given an interface, define the preserved property as the set of conditions on the values returned by the interface's queries (its getters) that an instance of it may be in. You can think of the invariant as defining the legal states of the object.

**For example, the `Even` interface:**

```java
interface Even {
    int get();
    void next();
}

```

The "state" of an object of type `Even` is defined by the information its queries return, that is, by the value returned by `get()`.

- **Syntactically,** `get` may return any whole number (in the range of `int`), including odd ones. So the set of possible states of an `Even` object is `{Integer.MIN_VALUE, ..., -3, -2, -1, 0, 1, 2, 3, ..., Integer.MAX_VALUE}`.
- **The invariant of `Even`** cuts that down to a smaller set, the right one in terms of meaning: `{Integer.MIN_VALUE, ..., -2, 0, 2, ..., Integer.MAX_VALUE - 1}`.

In other words, the invariant formally defines **the meaning of the interface**, instead of the informal explanation in the documentation or the context of the interface's name.

How is the invariant defined formally? It is defined by conditions on the values returned by the interface's queries. For example, `get() % 2 == 0`. Technically, you write the invariant's conditions as a comment on the interface, with the tag `@INV`.

```java
interface Even {
    // @INV: get() % 2 == 0
    int get();
    void next();
}

```

Every future implementation of the interface must satisfy the invariant's criterion (usually it is checked by dedicated tests, as you will see).

The invariant defines the meaning of the interface as a whole. **Preconditions and postconditions** define the meaning of every method of the interface.

- **The precondition** (תנאי התחלה) defines the criterion that must hold before running a given method, as conditions on the values returned by the queries.
  - **A constraint on the state of the object** the method runs on. For example, a method that drives a car to a destination requires the car to have enough fuel.
  - **A constraint on the parameters** passed to the method. For example, the destinations may be only inside Israel.
- **The postcondition** (תנאי סיום) defines the result of running the method, as conditions on the queries.
  - **The state of the object** after the method runs. For example, the car's location after the driving method equals the destination parameter.
  - **The returned value.** For example, the trip's cost is computed correctly from its properties as given in the queries.

```java
interface Even {
    // @INV: get() % 2 == 0

    // @PRE: none
    // @POST: trivial (simple getter)
    int get();

    // @PRE: none
    // @POST: get() == @PRE(get()) + 2
    void next();
}

```

The notation `@PRE(get())` means the value that `get()` had when the method was entered, before it changed anything.

### Contracts for a stack

A second example, the `Stack` interface:

```java
interface Stack<T> {
    void push(T obj);
    T pop();
    boolean isEmpty();
    boolean isFull();
}

```

**Defining the stack's invariant.** The invariant is a constraint on the values returned by the queries. Check each query by itself, and also how they combine, to see whether there are values that do not fit the meaning of a stack.

- **`isEmpty`:** a stack can be empty or not, so there is no constraint on the boolean value `isEmpty()` returns (if we wanted to define a stack that is never empty, we would put `isEmpty() == false` in the invariant).
- **`isFull`:** likewise, a stack can be full or not, so there is no constraint.
- **`pop`:** what does the object returned by `pop` mean? It is the last object pushed onto the stack, the method's return value. Is there a general constraint on the type of the object returned (beyond its being of the stack's type `T`)? Can it return `null`, in other words, can the stack hold objects that are not defined? Assume that `null` cannot be stored in the stack. This is stated later, with the basic queries, as "no slot in use holds `null`".
- **`isEmpty` and `isFull` together:** can the stack be both empty and full? Assume not: `!(isEmpty() && isFull())`.

```java
interface Stack<T> {
    // @INV: !(isEmpty() && isFull())

    void push(T obj);
    T pop();
    boolean isEmpty();
    boolean isFull();
}

```

**Preconditions and postconditions.**

`push`:

- **Precondition:** the parameter `obj` cannot be `null` (`@param obj != null`), and the stack cannot be full (`!isFull()`).
- **Postcondition:** the stack is not empty (`!isEmpty()`). The contents of the stack from the start of the method did not change, except that the new object is added on top: the old elements are still there, in the same order, below it (there are no "pure" queries that do not change the stack that could describe it). The object passed as a parameter is at the top of the stack: the next `pop()` returns it (it cannot be described with a "pure" query that does not change the stack).

`pop`:

- **Precondition:** the stack cannot be empty (`!isEmpty()`).
- **Postcondition:** the stack is not full (`!isFull()`). The contents of the stack from the start of the method did not change, except that the last element is removed: the remaining elements are still there, in the same order. The object returned was at the top of the stack, the last object pushed: it is the top element as it was before the call.

**Design principles.** A contract is written with queries, the methods that only read the object. The `Stack` above has too few of them, and `pop` both changes the stack and returns a value, so using it inside a condition would change the very thing the condition describes. So we extend the interface with read-only methods, until the preconditions, postconditions, and invariant can be stated exactly.

- **Separate the interface's queries, which do not change the object, from its commands, which change the object but do not return anything.** In the basic version of the `Stack` interface you cannot separate them, because `pop` changes the object and also returns something. This is called command-query separation (CQS).
- **Separate basic queries and commands from derived ones,** which are specific uses of basic queries and commands.

For the `Stack` interface:

1. **Add three methods:**

```java
T itemAt(int i);
int size();
int capacity();

```

2. **Separate queries from commands.** Instead of `pop`, define a query and a command:

```java
T top();
void remove();

```

**Basic versus derived.** These methods derive from the basic ones, meaning they can be carried out with simple use of them:

```text
top()     ≡  itemAt(size() - 1)
pop()     ≡  top(), then remove()
isEmpty() ≡  size() == 0
isFull()  ≡  size() == capacity()

```

**The bottom line:** write the invariant, and the conditions of the **basic commands**, using only the **basic queries**. Take them one at a time.

**The invariant,** on the three basic queries:

```java
// @INV: 0 <= size() <= capacity() &&
//       for every i < size(): itemAt(i) != null
```

The size is never negative and never above the capacity, and no slot in use holds `null`.

**`remove`,** which takes off the top item:

```java
// @PRE:  size() > 0
// @POST: size() == @PRE(size()) - 1 &&
//        for every i < size(): itemAt(i) == @PRE(itemAt(i))
void remove();
```

You may call it only on a non-empty stack. Afterwards there is one item fewer, and every item that is left is the same as before.

**`push`,** which adds an item:

```java
// @PRE:  obj != null && size() < capacity()
// @POST: size() == @PRE(size()) + 1 &&
//        itemAt(size() - 1) == obj &&
//        for every i < size() - 1: itemAt(i) == @PRE(itemAt(i))
void push(T obj);
```

You may not push `null`, or push onto a full stack. Afterwards there is one item more, the new top is `obj`, and every item below it is unchanged.

The derived methods, `top`, `pop`, `isEmpty`, and `isFull`, need no separate contract: they are defined by the basic ones.

### Defining safety

:::definition id=def-safety title="Safety" source="materials/notes/lecture-notes.docx.pdf"

- **A safe object:** an object is safe if the invariants of every interface it implements hold throughout the program's run.
- **A safe run:** a run of a program is safe if all of its objects are safe.
:::

- **The run that reached the even number 3 is not safe.** The run that reached the even number 2 is safe.
- **Is the run that printed `HelGoodbyelo` safe?** Since no invariant was defined for the print task (for example, that it must print words from the English dictionary), the program is safe according to the definition.

## The contract between a method and its caller

The lecture slides present the same three clauses as a contract that also says whose bug it is when a clause turns out false.

:::definition id=def-dbc title="Precondition, invariant, and postcondition" source="materials/lectures/Chapter 9 - Design by Contract.pptx"

- **Precondition:** the condition the caller must establish before the call. The method may assume it.
- **A broken precondition:** the method's behavior is undefined, and the bug belongs to the caller.
- **Invariant:** a condition on the object that holds whenever none of its public methods is running.
- **A broken invariant:** the bug belongs to the class implementation.
- **Postcondition:** what the method guarantees about the object's state and its return value when it returns, provided the precondition held.
- **A broken postcondition:** the bug belongs to the method's implementation.
:::

`crop` is a method of an image class. It cuts the image down to one rectangle: it keeps the pixels inside the rectangle that starts at (`x`, `y`) and has width `w` and height `h`, and discards the rest. The figure shows its three clauses, which are worked out in the example below.

![The contract of crop, in the order a call meets it: precondition, invariant, postcondition](../../web/public/figures/contract-clauses.svg)

Defensive programming and a contract answer different questions.

- **Defensive programming** checks the inputs at run time and throws an exception when an input is invalid.
- **A contract** decides, at design time, who is responsible for making sure the data is valid. The method does not have to re-check what the caller already promised.

:::problem id=worked-crop-contract title="The contract for crop" source="materials/lectures/Chapter 9 - Design by Contract.pptx" kind=worked solution_origin=source
State the precondition, the invariant, and the postcondition of `crop`, an image method that keeps only the rectangle starting at (`x`, `y`) with width `w` and height `h`.

```java
/**
 * @pre x >= 0 && y >= 0 && x + w <= width && y + h <= height
 * @post width == w && height == h
 */
void crop(int x, int y, int w, int h);

```

:::solution

- **Precondition:** the coordinates `x` and `y` are non-negative, and the crop rectangle of width `w` and height `h` lies entirely inside the current image bounds.
- **Invariant:** the image dimensions are positive, and the length of the pixel buffer equals `width * height`.
- **Postcondition:** the image dimensions are updated to `w` and `h`, and the pixel buffer holds the pixels of the cropped region.
:::
:::

:::check id=chk-whose-bug
`crop` is called with a negative width. Whose bug is that?

- [ ] The implementation, because the invariant failed
- [x] The caller, because a precondition failed
- [ ] The garbage collector, because the buffer leaked

- **The caller is at fault:** a negative width breaks the precondition, and establishing the precondition is the caller's job.
- **The method owes nothing:** when the precondition does not hold, the method is not required to establish its postcondition.
:::

## Correctness of a concurrent run

How do you formally define the problems of the scenario that printed `HelGoodbyelo`, and of the run that took the even number from 0 to 2?

:::definition id=def-correctness title="Correctness" source="materials/notes/lecture-notes.docx.pdf"
The idea of correctness describes the run of a program, beyond the correctness of each of its objects.

- **A serial run is correct** if every method that was run satisfied the postcondition defined for it. In other words, all the operations in the code ran correctly.
- **For a concurrent run that is not enough.** In the third schedule of the even number, the postcondition of `next` holds for each thread separately (each one saw `get()` go from 0 to 2), yet the program as a whole is not correct: it reached 2 instead of 4.
- **A concurrent run is correct** if the result of running the methods concurrently could have been obtained by some serial run of the methods, in any order.
:::

Some examples:

- **`Hello Goodbye`:**
  - Method A runs `run` on a `MsgPrinter` with the field `Hello`.
  - Method B runs `run` on a `MsgPrinter` with the field `Goodbye`.
  - A serial run in the order A then B gives `Hello Goodbye`, and in the order B then A gives `Goodbye Hello`.
  - **The set of legal results is `{Hello Goodbye, Goodbye Hello}`.** The concurrent run that reached `HelGoodbyelo` is not correct, because that result is not in the set of legal results.
- **`Even`:**
  - Method A runs `next`, advancing the even number by 2.
  - Method B runs `next`, advancing the even number by 2.
  - A serial run in the order A then B gives 4, and in the order B then A also gives 4.
  - **The set of legal results is `{4}`.** The concurrent run that reached 2 is not correct, because that result is not in the set of legal results.

So the run that reached 3 is neither safe nor correct, and the run that reached 2 is safe but not correct.

## Practice

:::problem id=ps6-counter-race title="A counter without a lock" source="materials/sessions/PS6-2026-1.pptx" kind=exercise solution_origin=source
- Two threads each run a `Runnable` whose `run` calls `cnt.increment()` once.
- Both share the same `Counter` object `cnt`.
- The constructor starts `count` at 0.
- A method's **body** is the code that runs when it is called.

```java
public class Counter {
    private int count;
    public Counter() { count = 0; }
    public void increment() { count++; }
    public int getValue() { return count; }
}
```

:::check id=ps6-counter-race-q1
Which results can two completed calls to `increment` leave in `count`?

- [x] 2, when one call finishes before the other starts
- [ ] 0, because the two writes cancel
- [x] 1, when both threads read 0 before either of them writes

- **The result can be 2:** when one call finishes before the other starts, as in a serial run.
- **The result can be 1:** when both threads read 0 before either one writes, so one increment is lost.
- **The result cannot be 0:** each thread writes at least the value 1.
:::

:::check id=ps6-counter-race-q2
The body of `increment` is {{=read count into a register|start a new thread|call join}}, then {{=add 1 to that register|call sleep|call join}}, then {{=write the register back to count|delete count|allocate a new counter}}.

Those are the three steps of `count++`: read `count` into a register, add 1 to the register, and write the register back to `count`.
:::

:::check id=ps6-counter-race-q3
Which change would fix the lost update?

- [ ] Calling `getValue` after each `increment`
- [ ] Starting the two threads in the opposite order
- [x] Making the three steps of `count++` run as one, with no other thread in between

- **The lost update** happens because the other thread slips in between the read and the write of `count++`.
- **Only removing that gap helps.** Calling `getValue` reads the damage after it happened, and the start order does not decide which thread runs first.
- **How to make the steps run as one** is the subject of [Synchronization](topic:synchronization).
:::

:::

:::problem id=dolav-ps6-five-increments title="Five increments each, fewer than five" source="materials/sessions/raceConditionPS6animated.pptx" kind=exercise solution_origin=derived
- Two threads, T1 and T2, share the field `count`, which starts at 0.
- Each thread runs the loop below once.
- Each `count++` is three steps: read `count` into the thread's own register `r`, add 1 to `r`, write `r` back to `count`.

```java
for (int i = 0; i < 5; i++)
    count++;    // r = count;  r = r + 1;  count = r;
```

:::check id=dolav-ps6-five-increments-q1
With no interleaving inside a `count++`, `count` ends at {{=10|5|2}}. When the steps do interleave, it can end {{=even below 5|only at 10|only between 5 and 10}}.

- **Below 5 is possible.** A thread can hold an old value in its register for a long time, then write it back over many increments of the other thread.
- **This is the small version** of the class demo where two threads each added a million and the total came out well under a million.
:::

:::check id=dolav-ps6-five-increments-q2
Which schedule leaves `count` at 2, the smallest possible result?

- [x] T1 reads 0. T2 runs four full increments (`count` = 4). T1 writes 1. T2 reads 1. T1 runs its last four increments (`count` = 5). T2 writes 2.
- [ ] T1 runs all five increments, then T2 runs all five.
- [ ] T1 and T2 alternate whole increments, one each.

- **T1's first write** throws away T2's first four increments: `count` drops from 4 to 1.
- **T2's last read** saw 1, so its final write of 2 throws away T1's last four.
- **Whole increments in any order** never lose anything, so they give 10.
- **Why not 1 or 0:** every write puts at least 1 in `count`. The last write is some thread's fifth, and that thread read after its own earlier writes, so it read at least 1 and writes at least 2.
:::
:::

:::problem id=ps5-stack-contract title="The contract for Stack" source="materials/sessions/SPL_PS5.pptx" kind=exercise solution_origin=source
- `Stack` has `push`, `top`, `isEmpty`, and `size`.
- `push` rejects null.
- `top` returns the last pushed element and does not remove it.
- `size` is never negative. An empty stack has size 0.
- `size()@pre`: the value of `size()` when the method was entered.
- **Task:** sort the clauses into invariant, preconditions, and postconditions.

```java
interface Stack<T> {
    void push(T obj);     // adds obj on top; rejects null
    T top();              // the last element pushed, not removed
    boolean isEmpty();
    int size();
}
```

:::check id=ps5-stack-contract-q1
The postcondition of `push` writes the old size as {{=size()@pre|size()|capacity()}}.

The postcondition says that after `push(obj)`, `size()` equals `size()@pre + 1`, and `top()` equals `obj`.
:::

:::check id=ps5-stack-contract-q2
Which of these belong to the contract of `Stack`?

- [x] Invariant: `size() >= 0`, and `isEmpty()` is true exactly when `size()` is 0
- [ ] Postcondition of `top`: `size()` grows by one
- [x] Precondition of `push`: `obj != null`. Precondition of `top`: `!isEmpty()`
- [x] Postcondition of `top`: the result is the last element that was pushed and has not yet been removed, and `size()` is unchanged

`top` is a query, so its postcondition says `size()` is unchanged. Only `push` makes the size grow by one.
:::

:::check id=ps5-stack-contract-q3
Which test checks the precondition of `push`?

- [ ] Record `size()`, push `"a"`, and check that `size` grew by one and that `top` is `"a"`
- [x] Call `push(null)` and expect rejection
- [ ] Check `size` before and after, with no null argument

- **Testing the precondition:** call `push(null)`, which breaks the precondition, and expect it to be rejected.
- **Testing the postcondition:** push `"a"`, then check that the size grew by one and that `top` is `"a"`. That is the first option.
- **Testing the invariant:** check that `size` is valid before and after the call. That is the third option.
:::
:::

:::problem id=prac-dbc-counter title="A contract for a bounded counter" source="materials/lectures/Chapter 9 - Design by Contract.pptx" kind=exercise solution_origin=derived
A `Counter` counts from 0 up to a maximum that is fixed when it is created.

```java
interface Counter {
    int get();      // the current value
    int max();      // the largest value allowed
    void inc();     // adds 1
    void reset();   // goes back to 0
}
```

:::check id=prac-dbc-counter-q1
Which of these belong to the invariant of `Counter`?

- [x] `get() >= 0`
- [x] `get() <= max()`
- [ ] `get() == @PRE(get()) + 1`
- [ ] `get() < max()`

- **The invariant** describes every legal state: the value is never negative, and never above the maximum.
- **`get() == @PRE(get()) + 1`** compares the state before and after one method, so it is the postcondition of `inc`, not an invariant.
- **`get() < max()`** is too strict: a counter that has reached its maximum is in a legal state.
:::

:::check id=prac-dbc-counter-q2
The precondition of `inc` is {{=get() < max()|get() <= max()|none}}. Its postcondition is {{=get() == @PRE(get()) + 1|get() == max()|get() > 0}}. The postcondition of `reset` is {{=get() == 0|get() == @PRE(get()) - 1|none}}.

- **`inc` may run only when there is room for one more,** so it needs `get() < max()`. With `<=`, a full counter could go above the maximum.
- **`@PRE(get())`** is the value when `inc` was entered, so the postcondition says it went up by exactly 1.
- **`reset`** promises the value 0, whatever it was before.
:::

:::check id=prac-dbc-counter-q3
For each failure, whose bug is it?

A caller runs `inc()` when `get() == max()`: the bug belongs to {{=the caller|the method inc|the class}}.

After `reset()`, `get()` returns 1: the bug belongs to {{=the method reset|the caller|the class}}.

After a long run, `get()` returns -1: the bug belongs to {{=the class implementation|the caller|nobody}}.

- **A broken precondition** is the caller's bug: the caller had to make sure there was room before calling `inc`.
- **A broken postcondition** is the method's bug: `reset` promised 0.
- **A broken invariant** is the class's bug: no legal sequence of calls may reach a negative value.
:::
:::

:::problem id=prac-dbc-safe-correct title="Safe, correct, or neither?" source="materials/notes/lecture-notes.docx.pdf" kind=exercise solution_origin=derived
This `Even` starts at 0, and its invariant is `get() % 2 == 0`. Two threads each call `next()` once on the same object, with no synchronization.

```java
interface Even {
    int get();
    void next();   // moves to the next even number
}

class EvenImpl implements Even {
    private int counter = 0;
    public int get() { return counter; }
    public void next() {
        counter++;
        counter++;
    }
}
```

:::check id=prac-dbc-safe-correct-q1
Run the two calls one after the other, in either order. The legal results are {{=only 4|2 or 4|3 or 4}}.

A concurrent run is correct only if its result could come from some serial run. A then B gives 4, and B then A also gives 4, so 4 is the only legal result.
:::

:::check id=prac-dbc-safe-correct-q2
After both threads finish, `get()` returns one of these values. Classify each run.

A run that ends at 4 is {{=safe and correct|safe but not correct|neither safe nor correct}}.

A run that ends at 2 is {{=safe but not correct|safe and correct|neither safe nor correct}}.

A run that ends at 3 is {{=neither safe nor correct|safe but not correct|correct but not safe}}.

- **Safe** means the invariant holds: the value is even.
- **Correct** means the result is in the set of legal results, `{4}`.
- **2 is even but wrong:** two increments were lost, so the run is safe but not correct.
- **3 is odd:** one increment was lost, so the invariant is broken, and 3 is not a legal result either.
:::

:::check id=prac-dbc-safe-correct-q3
Thread A prints `Hello` and thread B prints `Goodbye`, one letter at a time. The run prints `HelGoodbyelo`.

With no invariant defined for printing, that run is {{=safe but not correct|neither safe nor correct|safe and correct}}.

- **Safe:** safety is defined by invariants, and no invariant was defined for the print task, so nothing was broken.
- **Not correct:** the serial runs print `Hello Goodbye` or `Goodbye Hello`, and `HelGoodbyelo` is neither.
:::
:::

:::examnote
- **What the question looks like:** it shows an interface and asks you to define the invariant, plus the precondition and postcondition of one method.
- **The usual traps:** an invariant that forgets the empty case, or a postcondition that holds only if no other code touches the object at the same time.
:::

:::problem id=exam-18a-q2 title="A bounded stack" source="materials/exams/18-a.pdf" kind=exam solution_origin=derived
- `Stack<T>` is bounded.
- `push` may store null. `pop` removes an element.
- `size`: current number of elements.
- `capacity`: the maximum. It never changes.
- `size()@pre`: the value of `size()` when the method was entered.
- **Task:** sort the clauses into invariant, preconditions, and postconditions.

```java
interface Stack<T> {
    void push(T data);    // adds data on top; data may be null
    T pop();              // removes and returns the top element
    int size();           // how many elements it holds now
    int capacity();       // the most it can ever hold
}
```

:::check id=exam-18a-q2-q1
The precondition of `push` is {{=size() < capacity()|data != null|size() == 0}}.

Since `push` may store null, the only precondition is that the stack has room. The postcondition is that `size()` equals `size()@pre + 1`, and that the next `pop()` returns `data`.
:::

:::check id=exam-18a-q2-q2
Which of these belong to the contract of the bounded `Stack<T>`?

- [x] Invariant: `0 <= size() <= capacity()`, and `capacity()` does not change
- [ ] `push` of null violates the precondition
- [x] `pop` has precondition `size() > 0`
- [x] The postcondition of `pop` is that `size()` is `size()@pre - 1`, and the result is the last element that was pushed and is still on the stack

- **The invariant** bounds the size: it is never negative and never exceeds the fixed capacity.
- **Pushing null** does not break anything, because the question explicitly allows it.
:::

:::check id=exam-18a-q2-q3
Which implementation breaks the postcondition even when only one thread calls it?

- [x] `size` grows past `capacity`, or `push` returns without storing `data`
- [ ] `capacity()` stays constant across calls
- [ ] `pop` returns the last element that is still on the stack

- **One thread is not enough to be correct:** keeping other threads out only stops them from interfering. If the code itself lets `size` pass `capacity`, or forgets to store `data`, the contract is still broken.
- **The other two options** describe correct behavior, so they break nothing.
:::
:::

:::problem id=exam-19a-q2 title="The invariant of a tree" source="materials/exams/19-a.pdf" kind=exam solution_origin=derived
A sorted binary tree stores values so they can be found fast.

- Each object is one node plus everything below it.
- A node holds one value.
- Left and right children are each a `SortedBinaryTree`, or `null` if empty.
- Smaller values go left, larger values go right.

```java
interface SortedBinaryTree<T extends Comparable<T>> {
    T getData();                       // the value stored at this node
    SortedBinaryTree<T> getLeft();     // the left child, or null if there is none
    SortedBinaryTree<T> getRight();    // the right child, or null if there is none
    void insert(T value);              // adds value; if the tree already holds it, nothing changes
}
```

Two facts you need:

- No duplicates: `insert` does nothing if the value is already there.
- `a.compareTo(b)`: negative if `a < b`, zero if equal, positive if `a > b`.

- The invariant describes the tree when no method is running.
- So it may use only the queries `getData`, `getLeft`, and `getRight`.
- **Task:** decide what a legal tree must satisfy, what the caller must provide, or who is at fault.

:::check id=exam-19a-q2-q1
Which claims belong to the invariant of `SortedBinaryTree`?

- [x] For every node, `getData() != null`
- [ ] A child may hold a datum equal to its parent
- [x] If `getLeft()` is not null, `getData().compareTo(getLeft().getData()) > 0`, and the left child satisfies the same invariant
- [x] If `getRight()` is not null, `getData().compareTo(getRight().getData()) < 0`, and the right child satisfies the same invariant

- **No duplicates:** the interface says `insert` does nothing when the value is already present, so no child can hold a value equal to its parent's.
- **Recursive invariant:** every subtree must satisfy the same invariant, not just the root.
:::

:::check id=exam-19a-q2-q2
The precondition of `insert` is a {{=non-null|duplicate|negative}} argument.

`insert` compares the new value with `compareTo`, which fails on null, and the invariant forbids null data. So the caller must pass a non-null value.
:::

:::check id=exam-19a-q2-q3
Two threads call `insert` on the same tree at the same time, and the tree ends up unsorted. What is at fault?

- [ ] The invariant, because it says nothing about threads
- [x] The implementation, because its several field updates inside `insert` can interleave with another thread's
- [ ] Nothing, because the invariant does not have to hold after `insert` returns

- **The invariant describes the tree when no method is running,** so it does not need to mention threads.
- **The implementation is at fault:** `insert` updates several fields, and another thread can run between those updates and break the invariant.
- **Whose problem that is:** a concurrency bug in the implementation. The invariant itself is still correctly stated.
:::

:::check id=exam-19a-q2-q4
Which postcondition does `insert` establish?

- [ ] All the field writes inside `insert` are one atomic update
- [ ] An equal key is stored under both children
- [x] The value is in the tree, the tree is still sorted, and a value that was already present is still present once

- **After `insert(v)`**, `v` is in the tree, and the tree is still sorted.
- **If `v` was already present**, it still appears exactly once, because duplicates are never added.
:::
:::

To sum up, safety is defined on objects, through the invariant of each interface, and correctness is defined on runs, by comparing a concurrent run with the serial runs of the same methods.

- **Next:** [Synchronization](topic:synchronization) shows the ways to keep a concurrent run safe and correct.
