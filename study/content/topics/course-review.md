---
id: course-review
title: Course review
blurb: "The main topics, the list of design patterns, and the structure of the exam."
sources:
  - "materials/notes/lecture-notes.docx.pdf"
---

You have reached the end of the course. This last chapter looks back over all of it: the story of the four parts and what each one taught, the design patterns the course built, and the structure of the exam.

1. **The main topics:** the four parts of the course, each as one short story.
2. **The design patterns:** every pattern the course built, what it is for, and where it appears.
3. **The exam:** its structure, its weights, and how to prepare.

## The main topics

The course asked one question again and again: what really happens when a program runs? Each part answered it for a different resource: memory, the processor, the network, and the disk.

### Part 1: memory, in C++

A running program lives in memory, and in C++ the programmer manages that memory by hand. This part went from the machine up to objects.

- **The machine and the process:** hardware, the operating system, and how source code becomes a running process. See [The run-time environment](topic:run-time-environment).
- **The stack and the heap:** where each variable lives and for how long. See [The memory model](topic:memory-model).
- **Variables:** a variable has content and an address. Pointers and references hold addresses. How variables are defined, passed, and returned, and what `const` promises. See [Variables, pointers, and references](topic:pointers).
- **Objects:** their structure, and their five moments of life: initialization, deletion, copying, assignment, and moving (the `&&` optimization). See [Classes and objects](topic:classes-and-objects), [The rule of three](topic:rule-of-three), and [The rule of five and smart pointers](topic:rule-of-five).
- **Inheritance and polymorphism:** the same five moments for a class that inherits, and how a virtual call finds its code, with dynamic and static binding. See [Inheritance and polymorphism](topic:inheritance).

The idea to keep: **an object that owns a resource must say how it is copied, moved, and destroyed.**

### Part 2: concurrency, in Java

Several threads share one memory, and they can damage an object or wait for each other forever. This part defined what "correct" means, and then how to keep it.

- **Threads:** what a thread is, and what threads share. See [Threads](topic:concurrency).
- **Correctness:** the invariant, preconditions, and postconditions, and the definitions of safety and correctness. See [Safety and correctness](topic:design-by-contract).
- **Keeping an object safe.** See [Synchronization](topic:synchronization).
  - Immutable objects and snapshots, which need no lock (snapshots require merging the copies at the end).
  - Lock-based synchronization: `synchronized`, a semaphore, a reader-writer lock, and CAS used as a lock.
  - Lock-free synchronization with CAS: try optimistically, and retry on failure.
- **Waiting:** `wait` and `notify`, and the pattern around them. See [Waiting for a condition](topic:waiting-and-liveness).
- **Liveness:** synchronizers built on waiting, the measures, the three failures (deadlock, livelock, starvation), and their fixes. See [Synchronizers and liveness](topic:liveness).

The idea to keep: **safety means nothing bad happens, and liveness means something good eventually happens. A good design needs both.**

### Part 3: communication, in Java

Processes do not share memory, so they exchange messages. This part built one general server, layer by layer.

- **The transport layer:** its services, and the TCP and UDP protocols. See [Communication between processes](topic:networking).
- **The general server,** in the application layer. See [Server design and the reactor](topic:reactor).
  - Encoding, framing, and decoding: turning messages into bytes and finding them again.
  - The protocol: what a message means.
  - The `ConnectionHandler`: one client, one decoder, one protocol.
  - The concurrency model: a single thread, a thread per client, a thread pool, or the reactor.
- **The command-invocation server:** the client sends an object that runs on the server. See [The command-invocation server](topic:serialization).

The idea to keep: **separate the layers. Bytes, messages, meaning, and threads each change without touching the others.**

### Part 4: databases, in SQL and Python

Memory disappears when the process ends. Data that must stay goes into a database. See [Databases](topic:persistence).

- **Designing a data model:** tables, keys, and the links between tables.
- **SQL:** defining tables, changing rows, and asking questions with queries.
- **An application** with logic on top and storage in a database underneath, connected by a persistence layer.

The idea to keep: **the logic works with objects, the database works with rows, and one layer translates between them.**

## The design patterns

A design pattern is a solution that proved itself and got a name. The course built these. If you can say what each one is for, and sketch its code, you know the course.

| Part | Pattern | What it is for | Where |
| --- | --- | --- | --- |
| Memory | Rule of 3 and rule of 5 | A class that owns a resource defines its copying, moving, and destruction | [The rule of three](topic:rule-of-three), [The rule of five](topic:rule-of-five) |
| Memory | Singleton | Exactly one object of a class, reachable from everywhere | [Databases](topic:persistence) (the persistence layer and the repository) |
| Memory | Smart pointer | An object that deletes the memory it points to when nobody needs it | [The rule of five](topic:rule-of-five) |
| Memory | Double dispatch | Choosing code by the dynamic types of two objects | [Inheritance and polymorphism](topic:inheritance) |
| Concurrency | Immutable object | An object that never changes needs no lock | [Synchronization](topic:synchronization) |
| Concurrency | Synchronized class (fully or partially) | Every access to the state goes through a lock | [Synchronization](topic:synchronization) |
| Concurrency | CAS | Change a value only if nobody changed it meanwhile, and retry otherwise | [Synchronization](topic:synchronization) |
| Concurrency | Versioned iterator | An iterator that notices that its collection changed | [Synchronization](topic:synchronization) |
| Concurrency | Guarded suspension (the wait-notify pattern) | Wait until a precondition is true | [Waiting for a condition](topic:waiting-and-liveness) |
| Concurrency | Semaphore | Let a fixed number of threads in | [Synchronizers and liveness](topic:liveness) |
| Concurrency | Reader-writer | Many readers, or one writer | [Synchronizers and liveness](topic:liveness) |
| Communication | BaseServer | One server skeleton, with the protocol and the concurrency model as parameters | [Server design and the reactor](topic:reactor) |
| Communication | Reactor | One thread does all the I/O without blocking, and a pool runs the protocol | [Server design and the reactor](topic:reactor) |
| Communication | ActorThreadPool | Tasks of one client run in order, never two at once | [Server design and the reactor](topic:reactor) |
| Communication | Remote-command-invocation server | The client sends a command object, and the server runs it | [The command-invocation server](topic:serialization) |
| Database | Application persistence pattern | DTOs, DAOs, and a repository between the logic and the database | [Databases](topic:persistence) |

The factory pattern from [Classes and objects](topic:classes-and-objects) is crossed out of this list in the lecture notes, so treat it as background.

## The exam

**Its structure:** four questions.

| Part | Share of the exam |
| --- | --- |
| Memory | 30% |
| Concurrency | 30% |
| Communication | 30% |
| Databases | 10% |

**A recommendation for studying:**

- **Go over the material.**
- **In terms of code,** put the emphasis on the design patterns.
- **Solve exams,** most recent years first. There are exams and solutions on the course site, and the practice cards at the end of each chapter here come from them.
- **Use the course mail, and the office hours.**
