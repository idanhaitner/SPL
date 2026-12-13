---
id: reactor
title: Server design and the reactor
blurb: "The protocol and the general server, four concurrency models, the reactor, and the actor thread pool."
sources:
  - "materials/notes/lecture-notes.docx.pdf"
  - "materials/lectures/Chapter 10 - Networking.pptx"
  - "materials/sessions/PS9 2026.pptx"
  - "materials/lectures/Chapter 11 - Reactor.pptx"
  - "materials/sessions/SPL_PS10.pptx"
  - "materials/sessions/SPL_PS11.pptx"
  - "materials/exams/15-a.pdf"
  - "materials/exams/15-a-solution.pdf"
  - "materials/exams/16-b.pdf"
  - "materials/exams/16-b-solution.pdf"
  - "materials/exams/17-a.pdf"
  - "materials/exams/17-a-solution.pdf"
  - "materials/exams/18-a.pdf"
  - "materials/exams/18-a-solution.pdf"
  - "materials/exams/18-b.pdf"
  - "materials/exams/18-b-solution.pdf"
  - "materials/exams/19-a.pdf"
  - "materials/exams/19-a-solution.pdf"
  - "materials/exams/19-b.pdf"
  - "materials/exams/19-b-solution.pdf"
  - "materials/exams/20-a.pdf"
  - "materials/exams/20-a-solution.pdf"
  - "materials/exams/20-b.pdf"
  - "materials/exams/20-b-solution.pdf"
  - "materials/exams/24-a.pdf"
  - "materials/exams/24-a-solution.pdf"
  - "materials/exams/24-b.pdf"
  - "materials/exams/24-b-solution.pdf"
  - "materials/exams/24-c.pdf"
  - "materials/exams/24-c-solution.pdf"
---

This chapter turns the print server into a general server pattern. The pattern is built from two parts, and each part is a parameter.

- **The protocol:** the "language" the server speaks, split into encoding and framing on one side, and the meaning of the messages on the other.
- **The concurrency model:** how the server manages conversations with several clients at once, from a single thread up to the reactor.
- **Synchronization inside the reactor:** keeping the messages of each client in order, with the actor thread pool, and keeping the selector's registrations on its own thread.

## The protocol

A protocol is the shared "language" of two processes: the rules of their conversation. Like a human language, it fixes how messages are built, what they mean, and how they follow each other:

| Part | Question it answers | In the print server |
| --- | --- | --- |
| **Encoding** | How does a message become bytes? | Java's `getBytes` |
| **Framing** | Where does one message end in the byte stream? | a newline |
| **Syntax** | What is inside a message? | one string |
| **Semantics** | What should happen when a message arrives? | print it |
| **Synchronization** | Which messages may come in which order? | any, at any time |

A richer example: a **price server**.

- **Encoding:** strings in UTF-8.
- **Framing:** the first two bytes of every message give its length.
- **Syntax and semantics:** `QUERY product` answers with `[<store price> ...]`, and `BUY product store` answers `SUCCESS` or `FAIL`.
- **Synchronization:** you may not `BUY` a product before you `QUERY` its price.

HTTP, between browsers and web servers, is another protocol, and so is STOMP, from the assignment.

### Two interfaces

The general server splits a protocol into two interfaces, so each can be swapped independently.

**`MessageEncoderDecoder`** handles encoding and framing: turning messages into bytes, and finding messages in a stream of bytes.

```java
public interface MessageEncoderDecoder<T> {
    byte[] encode(T message);
    T decodeNextByte(byte nextByte);   // a message when one is complete, else null
}
```

For the print protocol, a message is a line:

```java
public class LineMessageEncoderDecoder implements MessageEncoderDecoder<String> {
    private List<Byte> bytes = new LinkedList<>();

    public byte[] encode(String message) {
        return (message + "\n").getBytes(StandardCharsets.UTF_8);
    }

    public String decodeNextByte(byte nextByte) {
        if (nextByte == '\n') {               // the end of a message
            String ret = toUtf8String(bytes);
            bytes.clear();
            return ret;
        }
        bytes.add(nextByte);                  // still in the middle
        return null;
    }
}
```

**`MessagingProtocol`** handles syntax, semantics, and synchronization: what to do with a message, and when the conversation ends.

```java
public interface MessagingProtocol<T> {
    T process(T msg);           // the reply, or null for none
    boolean shouldTerminate();
}
```

For the print protocol:

```java
public class PrintingProtocol implements MessagingProtocol<String> {
    private boolean shouldTerminate = false;

    public String process(String msg) {
        if (msg.equals("bye!")) shouldTerminate = true;
        else System.out.println(msg);
        return null;
    }

    public boolean shouldTerminate() { return shouldTerminate; }
}
```

### The connection handler

A `ConnectionHandler` runs one conversation with one client: read bytes, let the encoder-decoder find messages, let the protocol answer them.

```java
public void run() {
    int b;
    while (!protocol.shouldTerminate() && (b = in.read()) >= 0) {
        T msg = encdec.decodeNextByte((byte) b);
        if (msg != null) {
            T reply = protocol.process(msg);
            if (reply != null)
                out.write(encdec.encode(reply));
        }
    }
}
```

Its fields are the client's `Socket`, and one encoder-decoder and one protocol object for this client.

### The base server

The server accepts clients, and gives each one a connection handler. The protocol and the encoder-decoder are parameters, passed as **factories**.

```java
public void serve() {
    ServerSocket serverSock = new ServerSocket(port);
    while (!Thread.currentThread().isInterrupted()) {
        Socket client = serverSock.accept();
        ConnectionHandler handler = new ConnectionHandler(
            client, encdecFactory.get(), protocolFactory.get());
        handler.run();
    }
}
```

- **Why factories (`Supplier`):** each client needs its **own** encoder-decoder and protocol, because each keeps the state of one conversation (half a message, or whether `bye!` arrived). `get()` makes a fresh one per client.
- **Shared data goes through the factory too:** when all the clients work on one thread-safe object, such as the server's database, create it once and let the factory hand it to every new protocol: `() -> new DBProtocol(db)`.

The print server is now one line:

```java
new BaseServer(7000,
               () -> new PrintingProtocol(),
               () -> new LineMessageEncoderDecoder()).serve();
```

### STOMP, the assignment's protocol

STOMP is a text protocol that runs over a reliable stream such as TCP. The two sides exchange **frames**:

```text
SEND
destination:/topic/a

hello topic a
^@
```

- **The first line** is the command.
- **Then zero or more headers,** one `name:value` on each line.
- **Then an empty line, and the body.** Only `SEND`, `MESSAGE`, and `ERROR` frames may have a body.
- **The frame ends with the null character** `'\0'`, written `^@`. That is STOMP's framing.

| Frame | Sent by | Headers | Meaning |
| --- | --- | --- | --- |
| `CONNECT` | client | `accept-version`, `host`, `login`, `passcode` | Opens the session |
| `CONNECTED` | server | `version` | The connection was accepted. Otherwise the server sends `ERROR` |
| `SUBSCRIBE` | client | `id`, `destination` | Subscribes to a destination (a topic) |
| `UNSUBSCRIBE` | client | `id` | Cancels the subscription with that id |
| `SEND` | client | `destination` | Sends the body to a destination |
| `MESSAGE` | server | `subscription`, `message-id`, `destination` | What each subscriber of that destination receives, each with a unique `message-id` |
| `DISCONNECT` | client | `receipt` | The client is about to leave |
| `RECEIPT` | server | `receipt-id` | Answers a frame that carried a `receipt` header |
| `ERROR` | server | `message` | Something went wrong. The body describes it |

- **If the server cannot create a subscription,** it must send `ERROR` and close the connection.
- **Leaving:** a client that just closes the socket cannot know that the server received all its frames. So it sends `DISCONNECT` with a `receipt` header, waits for the `RECEIPT`, and only then closes the socket.

## The server's concurrency model

`serve` above calls `handler.run()` itself, so the server talks to one client at a time. That decision should be a parameter too. Make it an abstract method:

```java
abstract class BaseServer {
    abstract protected void execute(ConnectionHandler handler);

    public void serve() {
        ...
        execute(handler);      // instead of handler.run()
    }
}
```

Now each concurrency model is a small subclass.

### 1. A single thread

```java
protected void execute(ConnectionHandler handler) {
    handler.run();
}
```

- **Pro:** simple, and needs no extra resources.
- **Con:** only one client is served at a time; everyone else waits.
- **Fits** a trivial protocol with few clients, such as a time server.

### 2. A thread per client

```java
protected void execute(ConnectionHandler handler) {
    new Thread(handler).start();
}
```

- **Pro:** every client is served at once.
- **Con, wasteful:** a new thread for every client, never reused. Creating a thread is expensive, each thread needs a fair amount of memory, and it is blocked most of the time, waiting for I/O.
- **Con, not scalable:** with thousands of clients, the server runs out of resources and crashes. With 1,000 clients it needs 1,000 threads.
- **Fits** only when the number of clients is small and bounded.

### 3. A thread pool

A fixed set of threads that keep running, each serving one client at a time, then taking the next. Java provides it as `ExecutorService`.

```java
ExecutorService pool = Executors.newFixedThreadPool(numThreads);

protected void execute(ConnectionHandler handler) {
    pool.submit(handler);
}
```

Inside, a pool is just the producer-consumer pattern from [Waiting and liveness](topic:waiting-and-liveness): a queue of tasks, and threads that loop on `taskQueue.remove().run()`.

- **Pro:** controlled use of resources, and threads are reused.
- **Con, utilization:** a thread serves a whole conversation, and spends most of it blocked on the client's socket, while other clients wait in the queue.
- **Con, fairness:** a few clients get full service, and the rest get none until they finish.

Think of a bank branch with a few clerks, each serving one customer from start to finish. That is model 3, and it is how most real systems work. Model 4 fixes its two problems.

### 4. The reactor

Two changes fix model 3.

- **Fairness:** a task handles **one message** of a client, not the whole conversation. Then a thread moves on to another client.
- **Utilization:** **one thread does all the I/O** with all the clients, and the other threads only process messages in memory, so they never block on a socket.

This is an **event-driven** server: many connections, few threads. A reactor with a pool of 10 workers runs 11 threads, however many clients are connected.

That one communication thread has a lot to do: accept new clients, read from every client, and write to every client. If any of those blocked, everyone would wait. Two tools make it possible.

- **Non-blocking I/O:** `read` returns what is there now (possibly nothing), `write` writes what fits now (possibly nothing), and `accept` returns a new client or `null`. Nothing waits.
- **A `Selector`:** instead of polling every client, the communication thread asks the selector to wake it when some client is ready to be accepted, read from, or written to.

![The reactor loop: one selector thread, ready keys, and a pool only for protocol work](../../web/public/figures/reactor-loop.svg)

The events the selector reports:

| Event | Means |
| --- | --- |
| `OP_ACCEPT` | a new client is connecting |
| `OP_READ` | at least one byte has arrived from a client |
| `OP_WRITE` | there is room to send at least one byte to a client |

- **Registering:** a channel is registered with the selector for the events to watch. The registration can carry an **attachment**, an object that is handed back when the event happens. The reactor attaches the client's connection handler.
- **The events are bit flags:** `OP_READ` is 1, `OP_WRITE` is 4, and `OP_ACCEPT` is 16. `OP_READ | OP_WRITE` (5) means both, and `ops & OP_READ` is not 0 exactly when the read flag is on.
- **`select()`** blocks until at least one registered channel is ready. The selector keeps three sets of keys: all the registered keys, the **selected** keys (those with a ready event), and the cancelled keys.

:::definition id=def-reactor title="Java NIO pieces of the reactor" source="materials/lectures/Chapter 11 - Reactor.pptx"

- **`Selector`:** the Java NIO object that the reactor's thread waits on. `select` returns when at least one registered channel is ready, and the thread then handles the ready channels.
- **`ServerSocketChannel` and `SocketChannel`:** the server and client channels. They can be made non-blocking with `configureBlocking(false)`.
- **`SelectionKey`:** the record of one channel's registration with the selector. Its interest set says which operations to watch (`OP_ACCEPT`, `OP_READ`, `OP_WRITE`), and `readyOps()` says which of them are ready now.
- **`ByteBuffer`:** a block of memory that data is read into and written out of.
:::


### The reactor, method by method

**`serve`** is the communication thread's loop. It sets up a non-blocking server channel, registers it for `OP_ACCEPT`, and then waits for events.

```java
ServerSocketChannel serverSock = ServerSocketChannel.open();
serverSock.bind(new InetSocketAddress(port));
serverSock.configureBlocking(false);
serverSock.register(selector, SelectionKey.OP_ACCEPT);

while (!Thread.currentThread().isInterrupted()) {
    selector.select();                          // block until some event
    for (SelectionKey key : selector.selectedKeys()) {
        if (!key.isValid()) continue;
        if (key.isAcceptable()) handleAccept(serverSock);
        else handleReadWrite(key);
    }
    selector.selectedKeys().clear();
}
```

**`handleAccept`** accepts the new client, makes its channel non-blocking, and registers it for `OP_READ`, with its connection handler attached to the key.

```java
SocketChannel client = serverSock.accept();
client.configureBlocking(false);
NonBlockingConnectionHandler handler = new NonBlockingConnectionHandler(
    readerFactory.get(), protocolFactory.get(), client, this);
client.register(selector, SelectionKey.OP_READ, handler);
```

**`handleReadWrite`** finds the client's handler on the key. On a read event, it reads the bytes and hands the processing to the pool. On a write event, it writes what is waiting.

```java
NonBlockingConnectionHandler handler = (NonBlockingConnectionHandler) key.attachment();
if (key.isReadable()) {
    Runnable task = handler.continueRead();
    if (task != null) pool.submit(task);
}
if (key.isWritable())
    handler.continueWrite();
```

**`updateInterestOps`** changes which events the selector watches for a client.

```java
void updateInterestOps(SocketChannel chan, int ops) {
    chan.keyFor(selector).interestOps(ops);
    selector.wakeup();
}
```

### The non-blocking connection handler

Each client has a handler with its channel, its encoder-decoder, its protocol, and a **write queue** of replies waiting to be sent.

**`continueRead`** runs on the communication thread. It only reads the bytes, then returns a task that does the rest on a worker thread.

```java
public Runnable continueRead() {
    ByteBuffer buf = ByteBuffer.allocateDirect(BUFFER_SIZE);
    if (chan.read(buf) < 0) {       // -1: the client disconnected
        close();
        return null;
    }
    buf.flip();
    return () -> process(buf);      // the worker's job
}
```

**The worker's task** decodes messages, processes them, and queues the replies. Queuing a reply means the selector should now also watch for `OP_WRITE`.

```java
private void process(ByteBuffer buf) {
    while (buf.hasRemaining()) {
        T msg = encdec.decodeNextByte(buf.get());
        if (msg != null) {
            T reply = protocol.process(msg);
            if (reply != null) {
                writeQueue.add(ByteBuffer.wrap(encdec.encode(reply)));
                reactor.updateInterestOps(chan, OP_READ | OP_WRITE);
            }
        }
    }
}
```

**`continueWrite`** runs on the communication thread. It writes as much as the channel accepts, and once the queue is empty, stops watching for `OP_WRITE`.

```java
public void continueWrite() {
    while (!writeQueue.isEmpty()) {
        ByteBuffer top = writeQueue.peek();
        chan.write(top);
        if (top.hasRemaining()) return;     // the channel is full; try later
        writeQueue.remove();
    }
    if (protocol.shouldTerminate()) close();
    else reactor.updateInterestOps(chan, OP_READ);
}
```

- **How much one write event sends:** at least one byte, so possibly only a part of one reply, because the event only promises room for one byte. At most, all the replies in the queue, when the channel has room for all of them.

The interest set needs care, especially `OP_WRITE`.

- **Read:** usually stays on for the whole connection. Turning it off is a way to handle overload, for example when the output queues are full. The requests then pile up in the operating system, and TCP slows the sender down.
- **Write:** turn it on when there is something to send, and off when everything was sent.

:::trap
Leaving `OP_WRITE` set when there is nothing to send makes `select` spin.

- **Why:** a channel is almost always ready for writing, so `select` returns immediately, finds nothing to do, and loops again, burning a whole CPU core.
- **The fix:** set `OP_WRITE` only while the write queue holds bytes, and clear it as soon as the last of them has been written.
:::


:::check id=chk-write-interest
A channel's write queue is empty, and `OP_WRITE` is still set. What does the selector thread do?

- [ ] It blocks in `select` until the client sends a byte
- [x] It spins, because the channel is already ready for writing
- [ ] It closes the channel

- **Why it spins:** a channel with free space in its send buffer counts as ready for writing, so `select` returns immediately, over and over.
- **The fix:** clear `OP_WRITE` from the interest set, and set it again only when a reply is waiting in the write queue.
:::


Other common mistakes in a reactor:

- **Reading with no limit,** which fills the buffers and the queues.
- **A heavy or blocking loop on the communication thread,** which stalls every client.
- **Changing `interestOps` from a thread that is not the communication thread.**

And what a reactor does **not** solve:

- **It does not make computations faster,** and it does not replace the thread pool.
- **It does not promise fairness.** A "noisy" connection can take over, unless it is limited.
- **It does not fix logical problems,** such as a deadlock.

### ByteBuffer indexes

All the I/O in NIO goes through buffers. `ByteBuffer.allocate(n)` creates a buffer of `n` bytes, and `ByteBuffer.wrap(bytes)` creates one around an existing array.

A `ByteBuffer` keeps three indexes: `position`, `limit`, and `capacity`. It always holds that `0 <= position <= limit <= capacity`.

- **`capacity`** is the buffer's total size, and it never changes.
- **Filling the buffer:** `channel.read` and `put` store bytes at `position`, and advance `position` past them.
- **`flip`** switches the buffer from filling to draining: it sets `limit` to the current `position`, and `position` to 0. The next `get` or `channel.write` then reads exactly the bytes that were just stored.
- **`clear`** sets `position` to 0 and `limit` to `capacity`, which makes the whole buffer available for the next fill.

![Before flip the readable window is empty because position is already at the end of the data. flip sets limit to that end and position to 0](../../web/public/figures/buffer-flip.svg)

:::problem id=worked-flip title="Flipping a buffer" source="materials/sessions/SPL_PS10.pptx" kind=worked solution_origin=source
You have just read 5 bytes into the buffer and now want to write them out. What does `flip` change?

```java
ByteBuffer buf = ByteBuffer.allocate(16);
channel.read(buf);    // position == 5, limit == 16
buf.flip();
channel.write(buf);
```

:::solution

- **What `flip` does:** it sets `limit` to 5 and `position` to 0, so the buffer is ready to be read from.
- **Then `channel.write(buf)`** sends exactly those five bytes. The capacity is still 16.
- **Without `flip`:** the write would start at position 5 and stop at limit 16, sending the empty tail of the buffer instead of the data.
- **Calling `flip` twice in a row** is also a bug: the second call sets `limit` to 0, because `position` is already 0, so the buffer looks empty.
:::
:::


## Synchronization in the reactor

The reactor is a concurrent program, so look for places where two threads touch the same data. There are two kinds.

### 1. The communication thread and a worker

Each client's `writeQueue` is filled by workers and emptied by the communication thread, at the same time. So it must be a thread-safe queue:

```java
private final Queue<ByteBuffer> writeQueue = new ConcurrentLinkedQueue<>();
```

A thread-safe queue makes each call safe, but not a check followed by an action. Look at the end of `continueWrite`:

```java
if (writeQueue.isEmpty())                     // 1. the communication thread sees "empty"
    reactor.updateInterestOps(chan, OP_READ); // 3. ... and stops watching OP_WRITE
```

If a worker adds a reply at step 2, between the check and the change, the reply sits in the queue while the selector no longer watches for writing. The client, waiting for that reply, may never send anything again, so nothing ever wakes the reactor to send it. You will see below how the final design solves this.

### 2. Two workers on the same client

If a client's bytes arrive in two reads, two tasks for the same client may run at once, on two workers. Both feed bytes into the client's single encoder-decoder, and the messages get mixed.

**Attempt 1: lock the handler inside the task.**

```java
return () -> {
    synchronized (this) { process(buf); }
};
```

The bytes no longer mix, but their **order** is not kept. The tasks entered the pool in order, yet the worker holding the second task may be scheduled first. If the first read held `AB;C` and the second `D;`, the second task runs first, and the server executes a message `D` that the client never sent.

**Attempt 2: keep a queue of tasks per client.** Every pool task locks the handler, and runs the oldest task in that client's queue. Now whichever worker runs, the order is kept. But if one client sends many messages, several workers take its tasks and all but one wait on its lock, while other clients wait in the pool's queue.

**Attempt 3: never put two tasks of the same client in the pool at once.** That is the **actor thread pool**.

### The actor thread pool

Call each client an **actor**. The pool keeps:

- **`acts`:** a queue of pending tasks for each actor,
- **`playingNow`:** the set of actors that have a task in the pool right now.

**`submit`** runs a task right away only if the actor is idle. Otherwise the task waits in the actor's queue.

```java
public void submit(T act, Runnable task) {
    synchronized (act) {
        if (!playingNow.contains(act)) {
            playingNow.add(act);
            execute(task, act);
        } else {
            pendingRunnablesOf(act).add(task);
        }
    }
}
```

**`execute`** wraps the task, so that when it finishes, the actor's next task is started.

```java
private void execute(Runnable task, T act) {
    threads.submit(() -> {
        try { task.run(); }
        finally { complete(act); }
    });
}
```

**`complete`** starts the next pending task of the actor, or marks the actor idle.

```java
private void complete(T act) {
    synchronized (act) {
        Queue<Runnable> pending = pendingRunnablesOf(act);
        if (pending.isEmpty()) playingNow.remove(act);
        else execute(pending.poll(), act);
    }
}
```

So each actor has at most one task in the pool, its tasks run in order, and the other workers stay free for other clients.

**Synchronization inside the pool.**

- **`submit` runs on the communication thread, and `complete` on a worker.** Both read and change the same actor's state, so both lock the actor.
- **`acts` is reached by many threads,** so it must be a thread-safe map, and `playingNow` a concurrent set (`ConcurrentHashMap.newKeySet()`).

**A memory detail.** When a client disconnects, the selector drops its key, and with it the last reference to the handler, so the garbage collector can free it. But `acts` still holds the handler as a key, so it would never be freed. The fix is a `WeakHashMap`, which drops an entry once nothing else refers to its key. `WeakHashMap` is not thread-safe, so its accesses go through a `ReadWriteLock`:

- **The read lock** can be held by many threads at once, as long as no thread holds the write lock. It is for operations that do not change the data, here `get`.
- **The write lock** is held by one thread only, and blocks all readers and writers. It is for changes, here `put`.
- **Why this lock:** a `put` changes the map's structure, so a `get` that runs at the same moment may return a wrong value. But `get` is called all the time and `put` rarely, so readers should not block each other, as they would with `synchronized`.

```java
private Queue<Runnable> pendingRunnablesOf(T act) {
    actsRWLock.readLock().lock();
    Queue<Runnable> pending = acts.get(act);
    actsRWLock.readLock().unlock();
    if (pending == null) {
        actsRWLock.writeLock().lock();
        acts.put(act, pending = new LinkedList<>());
        actsRWLock.writeLock().unlock();
    }
    return pending;
}
```

The reactor then uses the actor pool, with the handler as the actor:

```java
pool.submit(handler, task);
```

The notes also show a version of the actor pool that uses CAS instead of `synchronized`. It is reading material only, **not exam material**.

### Changing the selector only from the communication thread (an exam case)

Changing a channel's registration can **block** the changing thread while another thread is inside `select`. Here, a worker calls `updateInterestOps` after queuing a reply, while the communication thread sits in `select`, so the worker may get stuck.

The fix: only the communication thread touches the selector. Other threads leave it a **task** to do so.

```java
void updateInterestOps(SocketChannel chan, int ops) {
    SelectionKey key = chan.keyFor(selector);
    if (Thread.currentThread() == selectorThread) {
        key.interestOps(ops);
    } else {
        selectorTasks.add(() -> { if (key.isValid()) key.interestOps(ops); });
        selector.wakeup();            // get the communication thread out of select
    }
}
```

The communication thread runs those tasks each time it returns from `select`:

```java
selector.select();
while (!selectorTasks.isEmpty())
    selectorTasks.remove().run();
```

This also fixes the race at the end of `continueWrite`. A worker's change to `READ | WRITE` is now a task plus a `wakeup`, so it always runs after the communication thread's change to `READ`, and the final registration is `READ | WRITE`, as it should be.

### Reusing buffers

`continueRead` allocates a new `ByteBuffer` for every read. A small optimization keeps a shared pool of buffers instead, in a `ConcurrentLinkedQueue`. The exams' appendix uses it:

- **`leaseBuffer()`** takes a buffer from the pool and clears it, or allocates a new one when the pool is empty. `continueRead` calls it instead of allocating.
- **`releaseBuffer(buf)`** returns the buffer to the pool. The worker's task calls it in a `finally`, after it used all the bytes.

The full reactor code is in the course's class material.

### The reactor in the exams

Since 2017, the exams print this chapter's reactor in an appendix: `Reactor`, `NonBlockingConnectionHandler`, and `ActorThreadPool`. The exams of 2015 and 2016 use an older version with the same structure and other names.

| Older name | The same role as |
| --- | --- |
| `ConnectionAcceptor.accept()` | `handleAccept` |
| `ConnectionHandler.read()` and `write()` | `continueRead` and `continueWrite` |
| `_outData` | `writeQueue` |
| `ProtocolTask`, a `Runnable` kept for each client | the task that `continueRead` returns |
| `MessageTokenizer` | the decoding side of `MessageEncoderDecoder` |
| `ServerProtocol.processMessage` | `MessagingProtocol.process` |

The official solutions check the same few rules again and again.

- **Division of work:** only the communication thread reads from channels, writes to them, and changes the selector. Decoding, the protocol, and encoding run in tasks on the pool.
- **Another thread never does the communication thread's job directly.** It leaves the work in a queue (`writeQueue`, `selectorTasks`) and the communication thread does it.
- **First add the reply to `writeQueue`, then ask for `OP_WRITE`.** The solution of 19-a takes a point off for the other order.
- **Count where the thing really happens:** bytes are written when `chan.write` returns, and it returns how many. A message is handled when `process` returned.

## Practice

:::problem id=ps10-flip title="A partial write after flip" source="materials/sessions/SPL_PS10.pptx" kind=exercise solution_origin=derived
A server sends the reply `PONG` on a non-blocking channel.

```java
ByteBuffer buf = ByteBuffer.allocate(12);
buf.put("PONG".getBytes());      // line 2: stores four bytes
buf.flip();                      // line 3
int n = channel.write(buf);      // line 4: this time n == 3
```

- **A `ByteBuffer` has three indexes:** `position`, `limit`, and `capacity`. `put` stores at `position` and advances it. `channel.write` sends the bytes from `position` up to `limit`, and advances `position` past what it sent.
- **`flip`** sets `limit` to the current `position`, and then `position` to 0.
- **The channel is non-blocking,** so `write` sends only what fits now. Here it took 3 of the 4 bytes.

:::check id=ps10-flip-q1
Which of these are true right after line 2, before `flip`?

- [ ] `limit` is 4, because four bytes were stored
- [x] `position` is 4
- [ ] `capacity` is 8, because four bytes are used
- [x] `limit` is 12

- **A new buffer** starts with position 0, and with limit and capacity both 12.
- **`put` moves only `position`.** After four bytes it is 4. Limit and capacity are still 12.
- **`capacity` never changes** for the whole life of the buffer.
:::

:::check id=ps10-flip-q2
Right after line 3, `position` is {{=0|4|12}}, `limit` is {{=4|12|0}}, and `capacity` is {{=12|4|8}}.

- `flip` moves the limit to where the data ends, which is 4, and resets the position to 0.
- The window from `position` to `limit` now holds exactly the four bytes of `PONG`.
- The capacity stays 12.
:::

:::check id=ps10-flip-q3
Line 4 sent only 3 bytes. What is the buffer's state now, and what should the server do with it?

- [ ] `position` is 0 and `limit` is 1, so it should call `flip` and then `write` again
- [ ] `position` is 3 and `limit` is 4, so it should call `flip` again and then `write`
- [x] `position` is 3 and `limit` is 4, so it should keep the buffer and call `write` again later, with no second `flip`
- [ ] `position` is 4 and `limit` is 4, so the buffer is empty and it should call `clear`

- **`write` advanced `position` by the 3 bytes it sent.** The limit is still 4, so one byte, the `G`, is left, and `buf.hasRemaining()` is true.
- **A later `write`** continues from position 3 and sends that last byte.
- **A second `flip` is a bug here:** it would set `limit` to 3 and `position` to 0, so the server would send `PON` again and never send the `G`.
:::
:::

:::problem id=ps11-actor-order title="Two messages from one bidder" source="materials/sessions/SPL_PS11.pptx" kind=exercise solution_origin=derived
An auction server is built as a reactor: one selector thread reads from all the clients, and a pool of worker threads runs the protocol.

- **One client sends two messages, in this order:** `OPEN lamp`, and then `BID lamp 40`.
- **The protocol's rule:** a bid on an item that is not open yet is rejected.
- **Each message arrives in its own read.** For each read the selector thread creates one task: R1 processes `OPEN lamp`, and R2 processes `BID lamp 40`.

**Version A** gives the tasks to an ordinary pool:

```java
ExecutorService pool = Executors.newFixedThreadPool(4);

// on the selector thread, for each read event of a client
Runnable task = handler.continueRead();   // reads the bytes, returns the work to do
pool.submit(task);                        // R1, and a moment later R2
```

**Version B** gives them to an actor thread pool. The actor is the client's `handler`:

```java
class ActorThreadPool<T> {
    // runs the tasks of one actor one at a time, in the order they were submitted
    public void submit(T actor, Runnable task) { ... }
}

actorPool.submit(handler, task);          // R1, and a moment later R2
```

:::check id=ps11-actor-order-q1
In version A, can the bid be rejected?

- [ ] No. A fixed pool starts tasks in the order they were submitted, so R1 always ends before R2 begins
- [ ] Yes. The selector thread may submit R2 to the pool before it submits R1
- [x] Yes. To the pool, R1 and R2 are two unrelated tasks, so two free workers take them, and R2's worker may run first
- [ ] No. Both tasks use the same `handler`, and a pool never runs two tasks that share an object

- **The selector thread submits in order,** R1 and then R2. The problem starts after that.
- **An ordinary pool keeps no record** that both tasks belong to one client. Two free workers take one task each, and the scheduler decides which worker runs first.
- **If R2 runs first,** the server processes `BID lamp 40` before `OPEN lamp`, and rejects a legal bid.
:::

:::check id=ps11-actor-order-q2
In version B, the pool keeps {{=a queue of waiting tasks for each actor|one queue of waiting tasks shared by all actors|one lock that every worker must hold}}.

R2 is submitted while R1 is still running. R2 {{=waits in the queue of its handler|starts at once on another free worker|is dropped, and the client must send it again}}.

R2 starts {{=when R1 completes|when the selector thread has no events|when every other client is done}}.

- An actor pool keeps a separate queue for each actor, and puts at most one task of an actor in the pool at a time.
- While R1 runs, R2 waits in the handler's own queue.
- When R1 completes, the pool starts the handler's next task, R2. So one client's messages run one at a time, in order.
:::

:::check id=ps11-actor-order-q3
While R1 is running, a second client sends `BID vase 15`, and the selector thread submits a task R3 with that client's handler as the actor. Which of these are true in version B?

- [ ] R3 waits until R1 and R2 are done, because an actor pool runs only one task at a time
- [x] R3 can run on another worker at the same time as R1, because it belongs to a different actor
- [x] The selector thread only submits R1, R2, and R3. It does not run the protocol itself
- [ ] R2 may still run before R1 when a worker is free

- **Order is kept inside one actor only.** Tasks of different actors run concurrently on the pool's threads.
- **The selector thread only hands tasks to the pool,** and goes back to `select`. The workers run the protocol.
- **R2 never passes R1,** because both belong to the same handler.
:::
:::

:::problem id=ps11-write-interest title="Watching for write" source="materials/sessions/SPL_PS11.pptx" kind=exercise solution_origin=derived
A scoreboard server is built as a reactor. Each client has one handler. Replies such as `GOAL 2:1` wait in the handler's write queue until the selector thread sends them.

```java
class ScoreHandler {
    private final Queue<ByteBuffer> writeQueue = new ConcurrentLinkedQueue<>();
    private SocketChannel chan;          // non-blocking
    private SelectionKey key;            // this channel's registration with the selector

    void send(ByteBuffer reply) {        // a reply is ready
        writeQueue.add(reply);
        key.interestOps(SelectionKey.OP_READ | SelectionKey.OP_WRITE);
    }

    void continueWrite() throws IOException {     // selector thread, on a write event
        while (!writeQueue.isEmpty()) {
            ByteBuffer top = writeQueue.peek();
            chan.write(top);                      // writes what fits now
            if (top.hasRemaining()) return;       // line A
            writeQueue.remove();
        }
        key.interestOps(SelectionKey.OP_READ);    // line B
    }
}
```

- **The interest set** of a key tells the selector which events to report for that channel.
- **`OP_READ`** is reported when at least one byte has arrived from the client.
- **`OP_WRITE`** is reported when the channel has room for at least one outgoing byte. That is true almost all the time.

:::check id=ps11-write-interest-q1
A student deletes line B. All the replies have been sent, and no client is sending anything. What does the selector thread do?

- [ ] It blocks in `select` and never wakes up, even when a client sends a message
- [ ] It sends the last reply again and again, because the reply is still in the queue
- [x] It spins: `select` returns at once, again and again, because the channel is ready for writing, and `continueWrite` finds nothing to send
- [ ] It closes the channel, because an empty write queue means the conversation is over

- **Without line B, `OP_WRITE` stays in the interest set.** An idle channel has room in its send buffer, so it always counts as ready for writing.
- **So `select` never blocks.** The loop runs non-stop and burns a whole CPU core, although nobody sends anything.
- **Line B is the cure:** once the queue is empty, watch only for `OP_READ`.
:::

:::check id=ps11-write-interest-q2
At line A, `top.hasRemaining()` is true. This means that {{=the channel took only a part of the reply|the whole reply was sent|the client closed the connection}}.

The method returns, and the interest set stays {{=OP_READ together with OP_WRITE|OP_READ alone|OP_WRITE alone}}.

The selector calls `continueWrite` again when {{=the channel has room again|a new reply is added to the queue|the pool has a free worker}}.

- A non-blocking `write` sends only what fits now. Bytes left in `top` mean the channel is full.
- The reply stays at the head of the queue, and `OP_WRITE` stays set, since there is still something to send.
- When the channel has room again, the selector reports a write event, and `continueWrite` goes on from where it stopped.
:::

:::check id=ps11-write-interest-q3
When should `OP_WRITE` be in a channel's interest set?

- [ ] For the whole life of the connection, so that a reply never has to wait
- [x] Only while the write queue holds bytes that were not sent yet
- [ ] Only while the client is sending, so that reads and writes take turns
- [ ] Never. `send` can call `chan.write` itself, and the whole reply always fits

- **Set it** when a reply is queued, as `send` does.
- **Clear it** as soon as the last queued byte was written, as line B does.
- **Writing directly is not enough:** a non-blocking `write` may take only a part of the reply, and then someone must be told when there is room for the rest.
:::

:::check id=ps11-write-interest-q4
A worker thread of the pool finishes processing a message and calls `send(reply)` itself, while the selector thread is inside `select`. Which of these are true?

- [x] `writeQueue` is now used by two threads: the worker adds, and the selector thread removes. So it must be a thread-safe queue, as `ConcurrentLinkedQueue` is
- [x] Calling `key.interestOps` on the worker thread is a problem: changing a registration can block while another thread is inside `select`
- [ ] The right fix is to delete line B, so that the worker never has to set `OP_WRITE`
- [x] A fix is that the worker leaves a small task for the selector thread, which changes the interest set, and then calls `selector.wakeup()`

- **Two threads, one queue:** the queue must be thread-safe.
- **Only the selector thread should touch the selector's registrations.** A change made by another thread can get stuck while the selector thread sits in `select`.
- **The fix:** other threads queue a task and call `wakeup`. The selector thread returns from `select`, runs the task, and makes the change itself.
- **Deleting line B** brings back the spin, which is a different bug.
:::
:::

:::problem id=ps10-stomp title="STOMP frames" source="materials/sessions/SPL_PS10.pptx" kind=exercise solution_origin=derived
STOMP is a text protocol for sending messages to topics. The two sides exchange **frames**. This is one frame:

```text
SUBSCRIBE
id:sub-1
destination:/topic/a

^@
```

- **The first line** is the command.
- **Then the headers,** one `name:value` on each line, in any order.
- **Then a blank line,** an optional body, and the null character `'\0'`, written here as `^@`.

The frames in this problem:

| Frame | Sent by | Headers | Meaning |
| --- | --- | --- | --- |
| `CONNECT` | client | `accept-version`, `host` | Opens the session. It is the client's first frame |
| `CONNECTED` | server | `version` | The `CONNECT` was accepted |
| `SUBSCRIBE` | client | `id`, `destination` | Asks to receive what is sent to that destination |
| `MESSAGE` | server | `subscription`, `message-id`, `destination` | Delivers one message to a subscriber |
| `DISCONNECT` | client | `receipt` | The client is about to leave |
| `RECEIPT` | server | `receipt-id` | The client's frame that carried this receipt number was processed |
| `ERROR` | server | `message` | Something went wrong |

A client has just opened a TCP socket to the server. It wants to receive the messages of `/topic/a`.

:::check id=ps10-stomp-q1
Which frames does the client send, and in which order, before messages can reach it?

- [ ] `SUBSCRIBE` with `id` and `destination`, and after the server's reply, `CONNECT`
- [ ] `MESSAGE` with `destination:/topic/a`, and after the server's reply, `SUBSCRIBE`
- [x] `CONNECT` with `accept-version` and `host`, and after the server's `CONNECTED`, `SUBSCRIBE` with `id` and `destination`
- [ ] Only `SUBSCRIBE` with `id` and `destination`, because the TCP socket is already connected

- **First:** `CONNECT`, with the headers `accept-version` and `host`. The client waits for `CONNECTED`, whose `version` header names the protocol version of the session.
- **Then:** `SUBSCRIBE`, with an `id` such as `sub-1`, and `destination:/topic/a`.
- **A TCP connection is not a STOMP session.** The client opens the session with `CONNECT`. And `MESSAGE` is a frame that only the server sends.
:::

:::check id=ps10-stomp-q2
The client sends the `SUBSCRIBE` frame. Which of these are true?

- [x] If the server cannot create the subscription, it answers with `ERROR`, and the `message` header says why
- [ ] The server rejects the frame if the `destination` header comes before the `id` header
- [x] If the subscription succeeds, whatever is sent later to `/topic/a` reaches this client as `MESSAGE` frames with `destination:/topic/a`
- [ ] If the subscription succeeds, the server answers with a second `CONNECTED` frame

- **On failure:** the server must send an `ERROR` frame, and close the connection.
- **On success:** messages that are sent to `/topic/a` from now on arrive as `MESSAGE` frames. `CONNECTED` answers only a `CONNECT`.
- **Header order does not matter** in STOMP.
:::

:::check id=ps10-stomp-q3
The server reads a client's frames from a TCP stream, byte by byte.

It knows that a whole frame has arrived when it reads {{=the null character|a blank line|the second newline}}.

The blank line inside a frame marks {{=the end of the headers|the end of the frame|the start of the next frame}}.

If one read from the socket brings a frame and a half, the half {{=is kept until its null character arrives|is thrown away|is processed as a short frame}}.

- **Framing:** every STOMP frame ends with `'\0'`. That is how the receiver finds message boundaries in a stream of bytes.
- **The blank line** only separates the headers from the body.
- **TCP does not keep message boundaries,** so the decoder must keep the bytes of an unfinished frame until the rest arrives.
:::

:::check id=ps10-stomp-q4
The client wants to leave, and to be sure that everything it sent was processed. It sends `DISCONNECT` with the header `receipt:77`. What does it wait for before it closes the socket?

- [ ] A second `CONNECTED` frame, which ends the session
- [x] A `RECEIPT` frame with `receipt-id:77`
- [ ] An `ERROR` frame, which is how the server ends every session
- [ ] Nothing. It may close the socket right after the `DISCONNECT`

- The `receipt` header asks the server to confirm this frame.
- The server answers with `RECEIPT` and the same number in `receipt-id`.
- Only then does the client close the socket. A client that just closes the socket cannot know that the server received all the frames it sent.
:::
:::

:::problem id=prac-reactor-encdec title="A length-prefixed chat message" source="materials/lectures/Chapter 11 - Reactor.pptx" kind=exercise solution_origin=derived
A chat server lets a message hold any text, including newlines. So a newline cannot mark the end of a message.

- **The framing:** every message starts with one byte that gives its length, and then comes the text. A message has 1 to 127 bytes of text.
- **The connection handler** feeds the decoder one byte at a time, and passes every complete message to the protocol.

```java
public interface MessageEncoderDecoder<T> {
    byte[] encode(T message);
    T decodeNextByte(byte nextByte);   // a message when one is complete, else null
}

public interface MessagingProtocol<T> {
    T process(T msg);                  // the reply, or null for none
    boolean shouldTerminate();         // true once the conversation is over
}

public class ChatEncoderDecoder implements MessageEncoderDecoder<String> {
    private byte[] bytes = null;       // null: the next byte is a length
    private int count = 0;

    public byte[] encode(String message) {
        byte[] text = message.getBytes(StandardCharsets.UTF_8);
        byte[] out = new byte[text.length + 1];
        out[0] = (byte) text.length;                    // the length first
        System.arraycopy(text, 0, out, 1, text.length); // then the text
        return out;
    }

    public String decodeNextByte(byte nextByte) {
        if (bytes == null) {                            // a length byte
            bytes = new byte[nextByte];
            count = 0;
            return null;
        }
        bytes[count++] = nextByte;
        if (count < bytes.length) return null;          // still in the middle
        String ret = new String(bytes, StandardCharsets.UTF_8);
        bytes = null;
        return ret;
    }
}
```

:::check id=prac-reactor-encdec-q1
The decoder receives six bytes, one at a time: the number 2, then `h`, `i`, then the number 3, then `y`, `o`.

After the number 2, `decodeNextByte` returns {{=null|the string 2|an empty string}}.

After `i`, it returns {{=the string hi|null|the string 2hi}}.

After `o`, it returns {{=null, because one more byte is missing|the string yo|the string 3yo}}.

- **The first byte of a message** is its length. The decoder only allocates room, and returns `null`.
- **The message is complete** when `count` reaches the length. After `h` and `i` the decoder returns `hi`, and sets `bytes` to `null`, so the next byte is a length again.
- **`y` and `o`** are two of three bytes. They wait in the array until the third arrives, possibly in a later read.
:::

:::check id=prac-reactor-encdec-q2
Which of these are true?

- [x] A message may contain `\n`, because this decoder never looks for a delimiter
- [x] The rule "`/leave` ends the conversation" belongs in a `MessagingProtocol`, in `process` and `shouldTerminate`, and not in this class
- [ ] `decodeNextByte` returns the message as soon as it has read the length byte
- [ ] If one read from the socket brings only half a message, those bytes are lost, and the client must send again

- **`MessageEncoderDecoder`** handles encoding and framing: bytes in, messages out, and back. Here the framing is a length prefix.
- **`MessagingProtocol`** handles the meaning: what to do with a message, what to reply, and when the conversation ends.
- **Nothing is lost between reads,** because the decoder keeps the unfinished message in its fields.
:::

:::check id=prac-reactor-encdec-q3
`encode("join")` returns {{=5|4|6}} bytes.

The first of them has the value {{=4|5|0}}.

The decoder on the other side uses that first byte to know {{=how many bytes to wait for|which client sent the message|which charset to use}}.

- **`"join"` is 4 bytes in UTF-8.** The encoder puts the length, 4, in front, so it returns 5 bytes.
- **The two sides must match:** the encoder writes the length exactly where the decoder expects it. With a delimiter protocol, the encoder would add the delimiter at the end instead.
:::
:::

:::problem id=prac-reactor-factories title="One protocol object per quiz client" source="materials/lectures/Chapter 11 - Reactor.pptx" kind=exercise solution_origin=derived
A quiz server asks every client the same question. The right answer is 42.

- **`ANSWER n;`** is a guess. The server does not reply to it.
- **`QUIT;`** ends the conversation. The server replies with the number of right guesses that this client sent.

```java
public class QuizProtocol {
    private int score = 0;
    private boolean done = false;

    public String process(String msg) {
        if (msg.equals("QUIT")) { done = true; return "SCORE " + score; }
        if (msg.equals("ANSWER 42")) score++;
        return null;
    }

    public boolean shouldTerminate() { return done; }
}

public class SemicolonDecoder {
    private final StringBuilder soFar = new StringBuilder();   // the message so far

    public String decodeNextByte(byte nextByte) {
        if (nextByte == ';') {
            String ret = soFar.toString();
            soFar.setLength(0);
            return ret;
        }
        soFar.append((char) nextByte);
        return null;
    }
}

class QuizServer {
    QuizServer(int port,
               Supplier<QuizProtocol> protocolFactory,
               Supplier<SemicolonDecoder> decoderFactory) { ... }

    // For every client it accepts: protocolFactory.get() and decoderFactory.get().
    // The client's bytes go to the decoder it got, and its messages to the protocol it got.
    // The conversation with a client ends when its protocol's shouldTerminate() is true.
    public void serve() { ... }
}
```

:::check id=prac-reactor-factories-q1
A student starts the server so that every client gets the same protocol object:

```java
QuizProtocol shared = new QuizProtocol();
new QuizServer(7000, () -> shared, () -> new SemicolonDecoder()).serve();
```

Ann sends `ANSWER 42;` twice. Then Ben, who sent no guess at all, sends `QUIT;`.

Ben receives {{=SCORE 2|SCORE 0|SCORE 1}}.

After that, the server's conversation with Ann {{=ends too|goes on as usual|ends only when Ann sends QUIT}}.

- **`score` is the state of one conversation.** With one shared object, Ann's two right guesses are counted in the same field that Ben's `QUIT` reads.
- **`done` is shared too.** Ben's `QUIT` sets it, so `shouldTerminate()` is now true for Ann's conversation as well.
:::

:::check id=prac-reactor-factories-q2
Now the protocols are separate, but every client gets the same decoder:

```java
SemicolonDecoder shared = new SemicolonDecoder();
new QuizServer(7000, () -> new QuizProtocol(), () -> shared).serve();
```

The bytes `ANS` arrive from Ann. Before the rest of Ann's message arrives, the bytes `QUIT;` arrive from Ben. What happens at Ben's `;`?

- [ ] The decoder returns `QUIT`, because it keeps the bytes of each client apart
- [x] The decoder returns `ANSQUIT`, so Ben's protocol sees no `QUIT`, and Ben gets no score
- [ ] The decoder returns `ANS`, and `QUIT` waits for the next `;`
- [ ] The decoder returns `null`, because the bytes came from two clients

- **The decoder holds half a message** in `soFar`. Ann's `ANS` was still there when Ben's bytes were appended.
- **At the `;`** it returns everything collected: `ANSQUIT`. Ben's protocol knows no such message, and returns `null`.
- **So each client needs a decoder of its own,** because each client is in the middle of its own message.
:::

:::check id=prac-reactor-factories-q3
The server is started correctly:

```java
new QuizServer(7000, () -> new QuizProtocol(), () -> new SemicolonDecoder()).serve();
```

Three clients connect, and each sends 10 messages. Which of these are true?

- [x] `protocolFactory.get()` runs 3 times, once for each accepted client
- [ ] `protocolFactory.get()` runs 30 times, once for each message
- [x] Every call to `get()` runs `new QuizProtocol()` again, so every client has its own `score`
- [ ] Passing one `QuizProtocol` object instead of a `Supplier` would work the same, because `score` is private

- **A `Supplier` is a factory.** Each `get()` runs the lambda's body, which creates a fresh object.
- **The server calls it once per client,** when it accepts the client, not once per message. All 10 messages of a client go to the same protocol object.
- **One object passed directly** would be shared by all the clients. `private` hides a field from other classes. It does not give each client a copy.
:::
:::

:::problem id=prac-reactor-models title="Choosing a concurrency model" source="materials/lectures/Chapter 11 - Reactor.pptx" kind=exercise solution_origin=derived
A server accepts clients in a loop, and creates a `ConnectionHandler` for each one. The server then calls `execute(handler)`. There are four ways to write it.

```java
class ConnectionHandler implements Runnable {
    // One client's whole conversation: reads from its socket, which blocks
    // while the client is silent, and writes the replies.
    public void run() { ... }
}

// 1. a single thread
protected void execute(ConnectionHandler h) { h.run(); }

// 2. a thread per client
protected void execute(ConnectionHandler h) { new Thread(h).start(); }

// 3. a thread pool: Executors.newFixedThreadPool(n)
protected void execute(ConnectionHandler h) { pool.submit(h); }

// 4. the reactor: no handler ever blocks on a socket.
//    One communication thread does the I/O of all clients, with non-blocking
//    calls and a selector. A pool task processes ONE message, then the thread is free.
```

:::check id=prac-reactor-models-q1
Pick the simplest model that serves each system well.

A backup server in a small office. About once an hour one machine connects, asks one question, gets a one-line answer, and disconnects: {{=a single thread|a thread per client|the reactor}}.

A classroom quiz with exactly 12 tablets. Each one stays connected for the whole lesson and answers often: {{=a thread per client|a single thread|a thread pool of 3}}.

A scoreboard that 30,000 phones stay connected to during a match. Each phone sends something a few times an hour: {{=the reactor|a thread per client|a single thread}}.

- **A single thread** serves one client at a time. That is enough when clients are rare and each conversation is one quick request.
- **A thread per client** serves everyone at once, and is fine when the number of clients is small and bounded. A pool of 3 would serve only 3 tablets for the whole lesson.
- **The reactor** holds tens of thousands of connections with a few threads, because no thread waits on a silent socket. 30,000 threads would exhaust the server.
:::

:::check id=prac-reactor-models-q2
5,000 clients are connected at the same time, and none of them disconnects.

With model 2, the server runs {{=5,000|8|1}} threads for them.

With model 3 and a pool of 8, the number of clients that get any service is {{=8|5,000|4,992}}.

The other clients {{=wait in the pool's queue until some conversation ends|are served between two messages of the first clients|are refused and disconnected}}.

With model 4 and a pool of 8, the socket I/O of all 5,000 clients is done by {{=1|8|5,000}} thread.

- **Model 2:** one thread for each client, never reused. Thousands of threads can exhaust the server's memory.
- **Model 3:** a pool thread runs a whole conversation, so 8 threads serve 8 clients. The other 4,992 handlers sit in the pool's queue, even when the 8 served clients are silent.
- **Model 4:** one communication thread does all the I/O. The 8 pool threads only process messages, one message per task, so every client gets a turn.
:::

:::check id=prac-reactor-models-q3
A connected client is silent for ten minutes in the middle of its conversation. Which of these are true?

- [x] In model 3, the pool thread that serves this client is blocked in `read` for those ten minutes
- [ ] In model 3, the thread goes back to the pool between two messages of this client
- [x] In model 4, no thread waits for this client. The selector wakes the communication thread when the client's bytes arrive
- [ ] In model 4, one pool thread is blocked in `read` on this client's socket
- [x] In model 4, a pool thread that processed one message of a client can then process a message of another client

- **Model 3 wastes the thread:** a task is a whole conversation, so the thread stays with its client, mostly blocked on the socket.
- **Model 4 fixes utilization:** only the communication thread touches sockets, and its calls never block.
- **Model 4 fixes fairness:** a task is one message, so a thread moves from client to client.
:::
:::

:::examnote
- **What the question looks like:** it asks you to replace a delimiter with a length prefix (15-b), to cap the number of threads (15-b), to write an encoder-decoder and a protocol for a new kind of message (18-b), or to write the `main` that starts a server around one shared object (20-b, 24-b, 24-c).
- **Short questions that come with it:** how many threads the server runs, what must change to move from the reactor to a thread per client, and which of the two survives 1,000 clients (20-b). Or why a thread-per-client server answered a handful of requests faster than a reactor, and what goes wrong if the company switches to it (18-b).
- **The usual traps:** treating one TCP read as one whole message, creating a heavy shared object once per client, or forgetting that UDP has no `accept`.
:::

:::examnote
- **What the question looks like:** it changes the reactor from the exam's appendix: UDP in place of TCP (15-a), priorities in the executor (16-b), framing on the selector thread and throughput counters (17-a), a second selector thread (18-a), a welcome message and a changed `continueWrite` (19-a), a changed actor pool (19-b), a logger (20-a), or extra communication threads (24-a, 24-b).
- **The usual traps:** putting a blocking or looping call on the selector thread, which stalls every client. Touching a channel or the selector from another thread. Forgetting that two threads now reach the same queue, buffer, or counter.
:::

:::problem id=exam-15a-q3 title="A reactor over UDP" source="materials/exams/15-a.pdf" kind=exam solution_origin=derived
A company runs an Echo server built as a reactor over TCP. These are the classes of the exam's reactor, trimmed:

```java
class Reactor {                    // one selector thread runs its loop
    Selector selector;
    ServerSocketChannel ssChannel;          // registered for OP_ACCEPT
}

class ConnectionAcceptor {         // on OP_ACCEPT
    void accept() { ... }                   // accepts a SocketChannel, creates its ConnectionHandler
}

class ConnectionHandler {          // one for each client
    SocketChannel _sChannel;                // registered for OP_READ, and for OP_WRITE when needed
    Vector<ByteBuffer> _outData;            // replies that wait to be written
    void read()  { ... }                    // _sChannel.read, then a ProtocolTask for the pool
    void write() { ... }                    // _sChannel.write from _outData
}

class ProtocolTask implements Runnable {    // pool thread
    public void run() { ... }               // a tokenizer finds whole messages in the bytes,
}                                           // the protocol processes each, the reply goes to _outData
```

**The task:** change the server to use UDP. It talks to every client through a single `DatagramSocketChannel`, instead of one TCP `SocketChannel` per client.

```java
class DatagramSocketChannel {      // can be registered with a selector, like SocketChannel
    // Non-blocking: the whole datagram is sent now, or nothing is sent and 0 is returned.
    int send(ByteBuffer src, SocketAddress target);
    // Non-blocking: a whole datagram is read and the sender's address is returned,
    // or null is returned when no datagram is waiting.
    SocketAddress receive(ByteBuffer dst);
}
```

:::check id=exam-15a-q3-q1
Which of these steps belong to changing the reactor from TCP to UDP?

- [ ] Keep `ConnectionAcceptor`, and let it accept a datagram connection for each new client
- [x] Remove the `ServerSocketChannel` and the `SocketChannel` of each client, and delete `ConnectionAcceptor`
- [x] Create one non-blocking `DatagramSocketChannel`, bound to the port, and register it with the selector, with a single `ConnectionHandler` for all the clients
- [x] Drop the tokenizer, because UDP already delivers each message as it was sent

- **UDP has no connections,** so there is nothing to accept. `ServerSocketChannel`, the per-client `SocketChannel`, and `ConnectionAcceptor` all go.
- **Instead,** one non-blocking `DatagramSocketChannel` is registered for `OP_READ`, or `OP_READ | OP_WRITE`, with one `ConnectionHandler` that serves everyone.
- **No framing is needed:** a datagram arrives as one whole message, so there are no message boundaries to look for.
:::

:::check id=exam-15a-q3-q2
All the datagrams now arrive on one channel, handled by one `ConnectionHandler`.

To know who sent a datagram, `read` uses the {{=SocketAddress|SocketChannel|SelectionKey}} that `receive` returns, and passes it to the `ProtocolTask`.

The list of replies, `_outData`, now holds pairs of {{=buffer and address|channel and selector|port and key}}.

`read` calls `receive` in a loop, until it returns {{=null|0|-1}}.

- **Receiving:** `read` calls the non-blocking `receive` again and again, and creates a `ProtocolTask` for each datagram. `null` means that nothing more is waiting.
- **Replying:** each task remembers the sender's address, so the reply can go back to the right client through the same channel, with `send`.
- **The output list** therefore holds pairs of (buffer, address): what to send, and to whom.
:::

:::check id=exam-15a-q3-q3
The exam asks for one advantage and one disadvantage of moving from TCP to UDP. Which pair is right?

- [ ] Advantage: every message arrives. Disadvantage: the server needs a socket for each client
- [x] Advantage: cheaper communication, because UDP never sends a message again. Disadvantage: a message may not arrive, or may arrive out of order
- [ ] Advantage: messages arrive in the order they were sent. Disadvantage: a handshake is needed before every message
- [ ] Advantage: `accept` returns faster. Disadvantage: messages may be merged into one

- **The gain is efficiency:** no connection, and no resending.
- **The price is reliability:** a message that was sent may be lost, or arrive in a different order.
- **There is no `accept` in UDP,** and a datagram is never merged with another.
:::

:::check id=exam-15a-q3-q4
Which of these are true?

- [x] The original TCP reactor could not use one `SocketChannel` for all its clients, because a TCP connection is between exactly two sockets
- [ ] In the UDP version, a separate `DatagramSocketChannel` for each client would make the communication more efficient
- [x] More channels would not help, because the reactor uses one thread for all the reading and writing
- [x] UDP does not keep the order of messages, so the `ProtocolTask` does not have to keep it either

- **TCP is one to one:** a socket holds a conversation with exactly one other socket.
- **One datagram channel is enough.** The reactor reads and writes with a single thread, so several sockets would not speed it up.
- **Order:** the TCP reactor must process a client's messages in order. Over UDP the order is not promised to begin with.
:::
:::

:::problem id=exam-16b-q3 title="Executor fairness" source="materials/exams/16-b.pdf" kind=exam solution_origin=derived
A student says two things about this reactor (it is the version of the older exams):

- **It gives no priority** to clients that used less of the server's communication.
- **It gives no priority** to a client whose number of handled requests is low. A request is one whole message.

```java
class Reactor {                               // the selector thread
    void run() {
        while (true) {
            selector.select();
            Iterator<SelectionKey> it = selector.selectedKeys().iterator();
            while (it.hasNext()) {
                SelectionKey key = it.next();
                it.remove();
                ConnectionHandler handler = (ConnectionHandler) key.attachment();
                if (key.isReadable()) handler.read();
                if (key.isWritable()) handler.write();
            }
        }
    }
}

class ConnectionHandler {                     // one for each client
    private ProtocolTask _task;               // this client's task, used again for every read

    void read() {                             // selector thread
        // ... _sChannel.read(buf) ...
        _task.addBytes(buf);
        executor.execute(_task);
    }

    void write() { /* selector thread: _sChannel.write(buf) for each waiting reply */ }
}

class ProtocolTask implements Runnable {
    void addBytes(ByteBuffer b) { ... }       // selector thread
    public void run() { ... }                 // pool thread: processes every whole message in the bytes
}

class Executor {
    private BlockingQueue<Runnable> taskQueue = new BlockingQueue<Runnable>();   // first in, first out

    public synchronized void execute(Runnable task) { taskQueue.enqueue(task); }
    // every pool thread loops on taskQueue.dequeue().run()
}
```

**Also given:** `PriorityBlockingQueue` extends `BlockingQueue`. It does not hand out the task that entered first, but the one with the highest priority. The priority comes from the tasks' `compareTo`, which the queue calls inside `enqueue`.

:::check id=exam-16b-q3-q1
Client A has received and sent many more bytes than client B. Which scenario shows that A can still be chosen first?

- [ ] The executor compares the byte counts of A and B, and picks the client with the larger count
- [ ] B's task enters the executor first, but a pool thread skips it and takes A's task
- [x] The selector thread wakes up from `select` with both clients ready. The iterator returns A's key first, so A's `read` runs first, and A's task enters the executor before B's
- [ ] A's task never leaves the executor, so B is never served

- **Two clients sent data,** and the selected keys hold both: A, and then B.
- **The selector thread calls `read` for A first,** so A's task is in the queue before B's, and the queue is first in, first out.
- **The same scenario shows the second claim:** replace "more bytes" with "more handled requests".
:::

:::check id=exam-16b-q3-q2
Tasks are put in the executor by {{=one thread only, the selector thread|the pool threads|one thread for each client}}.

The order in which they enter is decided by {{=the iterator over selector.selectedKeys()|the number of bytes of each client|the number of requests of each client}}.

At no stage does the reactor take into account {{=what happened in the past|which keys are ready|the attachment of a key}}.

- Only the selector thread calls `read`, and `read` is what puts a task in the executor.
- The order of the `read` calls is the order of the iterator over the selected keys. It has nothing to do with bytes or requests.
- The reactor keeps no history at all, so it cannot prefer a client that was served less.
:::

:::check id=exam-16b-q3-q3
The fix. Complete the code.

```java
// in the constructor of Executor
taskQueue = new {{=PriorityBlockingQueue|BlockingQueue|LinkedList}}<Runnable>();

class ProtocolTask<T> implements Runnable, Comparable<ProtocolTask<T>> {
    private int _ioBytes = 0;                    // bytes received from and sent to this client
    private volatile int _handledMessages = 0;   // requests of this client that were handled

    public void addToIoBytes(int n) { _ioBytes += n; }

    // policy 1: the client with the fewest bytes goes first
    public int compareTo(ProtocolTask<T> o) {
        return _ioBytes - o._ioBytes;
    }
}

// policy 2: the client with the fewest handled requests goes first
public int compareTo(ProtocolTask<T> o) {
    return {{=_handledMessages - o._handledMessages|o._handledMessages - _handledMessages|_ioBytes - o._ioBytes}};
}

// in ConnectionHandler.write, instead of the line _sChannel.write(buf);
_task.addToIoBytes({{=_sChannel.write(buf)|buf.capacity()|_outData.size()}});
```

- **The queue:** a `PriorityBlockingQueue` hands out the smallest task by `compareTo`.
- **Bytes received** are added in `addBytes`, with `b.remaining()`.
- **Bytes sent** are the value that `write` returns. The size of the buffer is wrong, because not all of it is necessarily sent.
- **Handled requests:** `run` does `_handledMessages++` after each message it processed.
- **Policy 2 speaks of the client's share** of all the requests the server handled. No total is needed: dividing both sides by the same total does not change the order.
:::

:::check id=exam-16b-q3-q4
Which of the two new fields needs synchronization?

- [ ] Both, with `synchronized (this)` around every use
- [ ] Neither, because every client has its own `ProtocolTask`
- [x] Only `_handledMessages`. A pool thread changes it in `run`, and the selector thread reads it in `compareTo`, so it is `volatile` or an `AtomicInteger`
- [ ] Only `_ioBytes`, because pool threads change it in `run`

- **`_ioBytes`** is changed in `read` and `write`, and read in `compareTo` when the task is put in the queue. All of these run on the selector thread, so nothing is needed.
- **`_handledMessages`** is changed by a pool thread and read by the selector thread. `volatile` or an `AtomicInteger` is enough.
- **Locking on `this` is a bad choice:** it would make the selector thread wait for a long time while the task runs.
:::
:::

:::problem id=exam-17a-q3 title="Where framing runs" source="materials/exams/17-a.pdf" kind=exam solution_origin=derived
**The current code** of the reactor: the selector thread only reads a `ByteBuffer` from the client's socket. A pool thread extracts the messages from it and executes them.

```java
// class NonBlockingConnectionHandler
public Runnable continueRead() {                      // selector thread
    ByteBuffer buf = leaseBuffer();
    // ... chan.read(buf) ...
    buf.flip();
    return () -> {                                    // pool thread
        while (buf.hasRemaining()) {
            T nextMessage = encdec.decodeNextByte(buf.get());
            if (nextMessage != null) {
                T response = protocol.process(nextMessage);
                if (response != null) {
                    writeQueue.add(ByteBuffer.wrap(encdec.encode(response)));
                    reactor.updateInterestedOps(chan, SelectionKey.OP_READ | SelectionKey.OP_WRITE);
                }
            }
        }
    };
}

public void continueWrite() {                         // selector thread
    while (!writeQueue.isEmpty()) {
        ByteBuffer top = writeQueue.peek();
        chan.write(top);
        if (top.hasRemaining()) return;
        writeQueue.remove();
    }
    // ... back to OP_READ only ...
}

// class Reactor, in handleReadWrite
if (key.isReadable()) {
    Runnable task = handler.continueRead();
    if (task != null) pool.submit(handler, task);     // pool is an ActorThreadPool
}

class ActorThreadPool<T> {
    // runs the tasks of one actor one at a time, in the order they were submitted
    public void submit(T actor, Runnable task) { ... }
}
```

**A student's proposal:** the selector thread will also extract the messages from the bytes it read, and pass each message, as a separate `Runnable`, to the pool.

**The exam also adds two methods to the reactor:**

- **`ioThroughput()`** returns `(byteRead + byteWritten) / time`.
- **`compThroughput()`** returns `processedMessages / (time * threadPoolSize)`.
- **`time`** is the time since the server started, in milliseconds.

:::check id=exam-17a-q3-q1
In the student's design, `continueRead` returns {{=a list of Runnables, one for each complete message|one Runnable for the whole buffer|the messages themselves, as strings}}.

The loop that calls `decodeNextByte` now runs on the {{=selector thread|pool thread}}.

`handleReadWrite` then {{=submits every task of the list to the pool|runs the tasks itself|submits only the first task}}.

- **One read can hold several messages,** so `continueRead` must return a list of tasks. An answer that handled only one message lost points.
- **Each task** only calls `protocol.process` on its message, and queues the response.
- **`handleReadWrite`** loops over the list and calls `pool.submit(handler, task)` for each task.
:::

:::check id=exam-17a-q3-q2
With the student's design, can `ActorThreadPool` be replaced by an ordinary `Executors.newFixedThreadPool(threads)`?

- [ ] Yes. The selector thread extracts the messages in order, so nothing can go wrong after that
- [ ] No. Two pool threads would feed bytes into the client's encoder-decoder at the same time, and mix them
- [x] No. Messages A and B of one client enter the pool's queue in order, and two threads take them in order, but from there the scheduler decides, so B may be executed before A
- [ ] Yes. A fixed thread pool executes its tasks strictly one after the other

- **The mixing of bytes is indeed gone:** only one thread, the selector thread, feeds the encoder-decoder.
- **The order problem remains:** two pool threads hold A and B, and nothing promises which of them runs first.
- **Fairness is a side issue here.** Answers that spoke only about starvation got half the points.
:::

:::check id=exam-17a-q3-q3
For the two methods, the reactor needs counters. Where is each one updated in the current code?

- [ ] Bytes written: when a response is added to `writeQueue`. Messages: when `decodeNextByte` returns a message
- [x] Bytes read: in `continueRead`, after the read. Bytes written: in `continueWrite`, the value that `chan.write(top)` returns. Messages: in the pool task, after the message was processed
- [ ] Bytes read and written: in `continueRead`. Messages: when the task is submitted to the pool
- [ ] All three: in the pool task, after `protocol.process` returns

- **Bytes are counted when they really pass through the socket:** after `chan.read`, and by the return value of `chan.write`.
- **A message is counted after it was executed,** not when it was extracted, and not when its task was submitted.
- **This was the whole point of the question.** A counter in the wrong place disqualified the answer.
:::

:::check id=exam-17a-q3-q4
Which of these are true about the implementation of the two methods?

- [x] The counters are used by several threads, so they need synchronization, for example `AtomicInteger`
- [x] `time` is `System.currentTimeMillis()` minus the time that `serve` saved when it started
- [ ] `compThroughput` divides only by the time, like `ioThroughput`
- [x] The number of pool threads must be saved in a field, because `compThroughput` divides by it

- **Synchronization:** the selector thread and the pool threads update the counters, and any thread may call the two methods. Two points were given for it.
- **`ioThroughput`** is `ioBytesNum / (now - initialTime)`.
- **`compThroughput`** is `compMsgNum / ((now - initialTime) * numThreads)`: messages per millisecond, per pool thread.
:::

:::

:::problem id=exam-18a-q3 title="A saturated selector" source="materials/exams/18-a.pdf" kind=exam solution_origin=derived
The company ACME runs a reactor server.

```java
class Reactor {
    private Selector selector;
    private ActorThreadPool pool;
    public void serve() { ... }    // the selector thread's loop: select, then for each ready key
}                                  // handleAccept, or handleReadWrite (read and write)

class ActorThreadPool { ... }      // the worker threads
```

- **One selector thread** runs `select`, and does `accept`, `read`, and `write` for all the clients.
- **Worker threads,** in an `ActorThreadPool`, run the protocol.
- **The finding:** the amount of traffic that passes through the server overloads the selector thread.
- **Shraga's proposal:** add worker threads, and move the server to a machine with more processors.
- **Nahum's proposal:** two selector threads.
  - Each selector thread has a `Selector` of its own.
  - The first selector thread is responsible for the `ServerSocketChannel`.
  - When a new client connects, it reaches the first selector thread. That thread gives the client's `SocketChannel` to the selector thread that has fewer clients. If both have the same number, it takes the client itself.
  - From that moment, only the chosen selector thread handles that `SocketChannel`.

:::check id=exam-18a-q3-q1
Can Shraga's proposal reduce the load on the selector thread?

- [x] No. The load comes from traffic, so the heavy work is the I/O, mainly reads and writes. Workers do no I/O, so the one selector thread is left with the same amount of work
- [ ] Yes. The added workers take over a part of the reads and writes
- [ ] Yes. A machine with more processors runs the one selector thread on several processors at once
- [ ] No. Extra workers never help a reactor, even when the protocol work is the heavy part

- **What is heavy:** the load was traced to traffic, so the costly operations are the I/O operations of the selector thread.
- **Why workers do not help:** they only run the protocol. New workers, and new cores for them, leave the single selector thread with at least the same work.
:::

:::check id=exam-18a-q3-q2
Why does Nahum's proposal work?

- [ ] It moves the protocol work from the workers to the second selector thread
- [ ] The second selector thread takes over `accept`, so the first is free to read and write
- [x] It splits the heavy operations, the reads and the writes, between two threads instead of one
- [ ] Two threads wait on the same `Selector`, so every event is handled twice as fast

- **The reads and writes are the problem,** and now each selector thread does them only for its own share of the clients.
- **`accept` stays on the first selector thread,** and each thread waits on its own `Selector`.
:::

:::check id=exam-18a-q3-q3
The implementation. The first reactor creates a second `Selector`, and a second `Reactor` object that runs `serve` on a new thread. `handleAccept(serverSock, sel)` accepts the client and registers its channel with the selector `sel`.

```java
// in serve(), on the first selector thread
selector2 = Selector.open();
Reactor second = new Reactor(pool, selector2);      // the same worker pool, its own Selector
new Thread(() -> second.serve()).start();
// ...
} else if (key.isAcceptable()) {
    handleAccept(serverSock,
        selector.keys().size() > selector2.keys().size() ? {{=selector2|selector|null}} : {{=selector|selector2|null}});
} else {
    handleReadWrite(key);
}
```

The `ServerSocketChannel` is registered with {{=only the first selector|both selectors|only the second selector}}.

- **`selector.keys()`** is the set of all the keys registered with a selector, so its size tells how many channels the selector serves.
- **The client goes to the selector with fewer keys.** On a tie the condition is false, and the first selector takes the client itself.
- **The second reactor** has no server channel. It only serves the clients that were handed to it, with the same worker pool.
:::
:::

:::problem id=exam-19a-q3 title="What an actor pool promises" source="materials/exams/19-a.pdf" kind=exam solution_origin=derived
The mechanism in `ActorThreadPool` makes sure of two things for each client that is connected to the server.

- **One at a time:** at any moment, only one request of the client is being handled.
- **In order:** if Request-1 reached the server before Request-2, then Response-1 is sent to the client before Response-2.

```java
public class ActorThreadPool<T> {
    // acts:       a map from each actor to the queue of its pending tasks
    // playingNow: the set of actors that have a task in 'threads' now
    private final ExecutorService threads;

    public void submit(T act, Runnable r) {           // called by the selector thread
        synchronized (act) {
            if (!playingNow.contains(act)) {
                playingNow.add(act);
                execute(r, act);
            } else {
                pendingRunnablesOf(act).add(r);       // the actor's queue in 'acts'
            }
        }
    }

    private void execute(Runnable r, T act) {
        threads.submit(() -> {
            try { r.run(); }
            finally { complete(act); }
        });
    }

    private void complete(T act) {
        synchronized (act) {
            Queue<Runnable> pending = pendingRunnablesOf(act);
            if (pending.isEmpty()) playingNow.remove(act);
            else execute(pending.poll(), act);
        }
    }
}
```

The reactor calls `pool.submit(handler, task)`: the actor is the client's connection handler, and the task handles the requests found in one read.

The handler's write side, which the selector thread runs on a write event:

```java
public void continueWrite() {
    while (!writeQueue.isEmpty()) {
        ByteBuffer top = writeQueue.peek();       // one buffer is one response
        chan.write(top);                          // non-blocking: writes what fits now
        if (top.hasRemaining()) return;
        writeQueue.remove();
    }
    if (protocol.shouldTerminate()) close();
    else reactor.updateInterestedOps(chan, SelectionKey.OP_READ);
}
```

:::check id=exam-19a-q3-q1
The task of Request-2 is submitted while the task of Request-1 of the same client is still running.

In `submit`, `playingNow.contains(act)` is {{=true|false}}.

So the task of Request-2 {{=is added to the pending queue of this actor|is handed to the threads at once|is dropped}}.

When the task of Request-1 ends, `complete` {{=takes the next pending task of the actor and executes it|removes the actor from playingNow|runs all the pending tasks together}}.

- **`playingNow`** holds the actors that have a task in the thread pool. A handler that is not there is added, and its task is executed. A handler that is there gets its task queued.
- **`execute`** wraps the task so that `complete` is called when its `run` ends.
- **`complete`** checks the actor's pending queue: if it is empty, the actor leaves `playingNow`. Otherwise the next task is sent for execution, as a new `Runnable`.
:::

:::check id=exam-19a-q3-q2
Which of these explain why the two promises hold?

- [x] Because of `playingNow`, at most one task of an actor is in the thread pool at any moment
- [x] The next task of an actor is executed only after the `run` of the previous one ended, so the requests are handled in arrival order, and the responses enter `writeQueue` in that order
- [ ] A fixed thread pool always runs its tasks in the order they were submitted, so the order is kept anyway
- [x] `complete` removes an actor from `playingNow` only when the actor's pending queue is empty

- **One at a time:** a second task of the same actor waits in the pending queue while the first runs.
- **In order:** the pending queue is first in, first out, and `complete` starts the next task only when the previous one is done.
- **An ordinary pool is not enough:** two of its threads can take two tasks of one client and run them in any order.
:::

:::check id=exam-19a-q3-q3
The exam asks to change `continueWrite` so that one write event sends exactly one response, completely:

```java
if (!writeQueue.isEmpty()) {
    ByteBuffer top = writeQueue.peek();
    while (top.hasRemaining())
        chan.write(top);
    writeQueue.remove();
}
```

Why does this go against the basic idea of the reactor, and hurt the server's performance?

- [ ] A pool thread now writes to the channel, which only the selector thread may do
- [ ] A response may now arrive in two parts, and the client cannot join them
- [x] The selector thread cannot leave the `while` until the channel's output buffer has taken the whole response, and meanwhile it serves no other client
- [ ] `OP_WRITE` is never turned off again, so `select` spins

- **The reactor's idea:** the selector thread never waits on one client. A non-blocking `write` sends what fits, and the thread moves on.
- **Here it loops** until the channel's output buffer has emptied enough to hold the entire response. When that buffer is full, the selector thread is held up, and the whole reactor slows down.
:::

:::check id=exam-19a-q3-q4
The exam asks that the server send the message `Welcome!` to a client right after `handleAccept` accepted it, while keeping the correct division of work in the server. Which solution does that?

- [ ] `handleAccept` writes the bytes of `"Welcome!"` straight to the client's channel
- [ ] `handleAccept` submits a task that first calls `updateInterestedOps` with `OP_READ | OP_WRITE`, and then adds the encoded response to `writeQueue`
- [x] `handleAccept` submits to the pool, with the handler as the actor, a task that asks the protocol for the welcome response, encodes it with the encoder-decoder, adds it to `writeQueue`, and then calls `updateInterestedOps` with `OP_READ | OP_WRITE`
- [ ] The selector thread builds the string in `handleAccept`, and registers the channel for `OP_WRITE` only

- **The protocol creates the response,** through a new method such as `createWelcomeResponse()`. The server itself stays generic.
- **The encoder-decoder turns it into bytes,** and the handler adds them to `writeQueue`. All of this is a task for the pool: `pool.submit(handler, handler.createWelcomeTask())`.
- **The order matters:** first add to `writeQueue`, and only then ask for `OP_WRITE`. The selector thread does the actual writing.
:::
:::

:::problem id=exam-19b-q3 title="The next request on the same worker" source="materials/exams/19-b.pdf" kind=exam solution_origin=derived
The reactor gives its tasks to an `ActorThreadPool`, with the client's connection handler as the actor. This is the pool's code:

```java
public class ActorThreadPool<T> {
    // playingNow: the set of actors that have a task in 'threads' now
    private final Map<T, Queue<Runnable>> acts = new WeakHashMap<>();   // pending tasks of each actor
    private final ExecutorService threads;
    private final ReadWriteLock actsRWLock = new ReentrantReadWriteLock();

    public void submit(T act, Runnable r) {
        synchronized (act) {
            if (!playingNow.contains(act)) { playingNow.add(act); execute(r, act); }
            else pendingRunnablesOf(act).add(r);
        }
    }

    private void execute(Runnable r, T act) {
        threads.submit(() -> {
            try { r.run(); }
            finally { complete(act); }
        });
    }

    private void complete(T act) {
        synchronized (act) {
            Queue<Runnable> pending = pendingRunnablesOf(act);
            if (pending.isEmpty()) playingNow.remove(act);
            else execute(pending.poll(), act);        // a new Runnable for the next request
        }
    }

    private Queue<Runnable> pendingRunnablesOf(T act) {
        actsRWLock.readLock().lock();
        Queue<Runnable> pending = acts.get(act);
        actsRWLock.readLock().unlock();
        if (pending == null) {
            actsRWLock.writeLock().lock();
            acts.put(act, pending = new LinkedList<>());
            actsRWLock.writeLock().unlock();
        }
        return pending;
    }
}
```

On a write event, the selector thread runs the handler's `continueWrite`:

```java
public void continueWrite() {
    while (!writeQueue.isEmpty()) {
        ByteBuffer top = writeQueue.peek();       // one buffer is one response
        chan.write(top);                          // non-blocking: writes what fits now
        if (top.hasRemaining()) return;
        writeQueue.remove();
    }
    if (protocol.shouldTerminate()) close();
    else reactor.updateInterestedOps(chan, SelectionKey.OP_READ);
}
```

:::check id=exam-19b-q3-q1
The exam asks to change `execute` and `complete`: when a request is done, the same thread goes on to the actor's next request, with no new `Runnable`, for as long as requests of this client are waiting. Complete the code.

```java
private void execute(Runnable r, T act) {
    threads.submit(() -> {
        Runnable next = r;
        do {
            try { next.run(); }
            finally { next = complete(act); }
        } while ({{=next != null|next == null|true}});
    });
}

private Runnable complete(T act) {
    synchronized (act) {
        Queue<Runnable> pending = pendingRunnablesOf(act);
        if (pending.isEmpty()) {
            {{=playingNow.remove(act)|playingNow.add(act)|pending.clear()}};
            return null;
        }
        return {{=pending.poll()|pending.peek()|null}};
    }
}
```

- **`complete` now returns** the actor's next task, or `null` when none is waiting.
- **The loop** runs the tasks one after the other, on the same thread.
- **What the graders looked for:** the first `Runnable` is still submitted, `run` is called outside the lock on the actor, the queue is read under the lock, and the actor is removed from `playingNow` at the end.
:::

:::check id=exam-19b-q3-q2
Which principle does this new version go against?

- [ ] Order: two requests of one client may now be handled in the opposite order
- [ ] Mutual exclusion: two requests of one client may now run at the same time
- [x] Fairness: an actor that got a thread keeps it until all its tasks are done
- [ ] Division of work: the selector thread now runs the protocol

- **The thread is not released** between two requests of the same actor.
- **An extreme example is starvation:** an actor whose requests keep arriving, or that has very many waiting, holds the thread and does not free it for the other clients.
- **In the original code** the next task is submitted to the pool again, so it waits behind the tasks of other actors.
:::

:::check id=exam-19b-q3-q3
Which of these are true about the code in this problem?

- [x] One write event sends at least a part of one response. One free byte in the channel's output buffer is enough for the event to happen
- [x] One write event sends at most all the responses in `writeQueue`, when the channel has room for all their bytes
- [ ] One write event always sends exactly one whole response
- [x] `acts.get` is under the read lock, because a `put` by another thread changes the map's structure, and a `get` that runs at that moment may return a wrong value
- [ ] The read lock lets only one thread at a time call `acts.get`

- **`continueWrite`** takes the first response, and tries to write it. If all of it was sent, it is removed, and the loop goes on to the next. If not, `hasRemaining` is true and the method returns. When the queue is empty, the channel goes back to `OP_READ` only.
- **A `ReentrantReadWriteLock` holds two locks.** The read lock can be held by many threads together, as long as the write lock is free. The write lock is held by one thread, and only when no thread holds the read lock.
- **Why not `synchronized`:** `get` is called nearly always, and `put` rarely. The read lock lets all the `get` calls run in parallel.
:::
:::

:::problem id=exam-20a-q3 title="A logger for the reactor" source="materials/exams/20-a.pdf" kind=exam solution_origin=derived
To follow the server's work, a logging mechanism is added to the reactor. It reports four actions to the file `reactor.log`: a client connected, bytes were read from a client, a client's message was executed, and bytes were sent to a client.

```java
public class Logger {
    OutputStream out;

    Logger(String filename) throws IOException {
        out = new FileOutputStream(filename);
    }

    public synchronized void log(byte[] msg) throws IOException {
        out.write(msg);
        out.flush();
    }
}
```

The places in the reactor that do those actions:

```java
// class Reactor, selector thread
private void handleAccept(ServerSocketChannel serverChan, Selector selector) {
    SocketChannel clientChan = serverChan.accept();
    // ... creates the handler, registers clientChan for OP_READ ...
}

// class NonBlockingConnectionHandler
public Runnable continueRead() {                  // selector thread
    // ... chan.read(buf) ...
    buf.flip();
    return () -> {                                // worker thread
        while (buf.hasRemaining()) {
            T nextMessage = encdec.decodeNextByte(buf.get());
            if (nextMessage != null) {
                T response = protocol.process(nextMessage);
                // ... adds the response to writeQueue ...
            }
        }
    };
}

public void continueWrite() {                     // selector thread, on a write event
    while (!writeQueue.isEmpty()) {
        ByteBuffer top = writeQueue.peek();
        chan.write(top);                          // non-blocking: writes what fits now
        if (top.hasRemaining()) return;
        writeQueue.remove();
    }
    // ... back to OP_READ only ...
}
```

:::check id=exam-20a-q3-q1
A shared `logger` is added to the reactor. Where does each call go?

`logger.log("connected".getBytes())` goes in {{=handleAccept, after accept|continueRead, after the read|the worker's task}}.

`logger.log("read".getBytes())` goes in {{=continueRead, after a successful chan.read|the worker's task, after decodeNextByte|handleAccept}}.

`logger.log("processed".getBytes())` goes in {{=the worker's task, after protocol.process|continueRead, before flip|continueWrite}}.

`logger.log("written".getBytes())` goes in {{=continueWrite, after chan.write|the worker's task, after the response joins writeQueue|handleAccept}}.

- **Each report sits next to the action itself.**
- **Three of the calls run on the selector thread:** in `handleAccept`, `continueRead`, and `continueWrite`.
- **One runs on a worker thread:** the report that a message was executed.
:::

:::check id=exam-20a-q3-q2
After this change, which threads may become blocked, and why?

- [x] The selector thread, because it calls `log`
- [x] A worker thread, because it calls `log`
- [x] One reason: `log` is `synchronized`, so a thread waits while another thread is inside it
- [x] Another reason: writing to a file through an `OutputStream` is blocking I/O
- [ ] Only the worker threads, because everything the selector thread does is non-blocking

- **Both kinds of threads call `log`,** so both can be blocked.
- **Two reasons:** the lock of the synchronized method, and the blocking write to the file.
- **A blocked selector thread** is the worst case: no client is served meanwhile.
:::

:::check id=exam-20a-q3-q3
The exam gives a class `FileChannel` for files. Like `SocketChannel`, it can be registered with a selector, it has `configureBlocking`, and its `write` can be non-blocking. The reactor must be changed so that no thread becomes blocked because of the log.

In the solution, `log` only {{=adds ByteBuffer.wrap(msg) to a thread-safe queue inside the logger|writes msg to the FileChannel|waits until the file is ready}}.

The log's `FileChannel` is made non-blocking, and registered with the selector for {{=OP_WRITE|OP_READ|OP_ACCEPT}}, with {{=the logger|a connection handler|the reactor}} as the attachment.

The queued buffers are written to the file by {{=the selector thread, on a write event of the file's channel|the worker that called log|a new thread for every message}}.

- **This is the same mechanism as `writeQueue`:** other threads only add to a queue, and the selector thread writes when the channel is ready.
- **The logger's `write`** looks like `continueWrite`: peek the first buffer, write, return if something remains, otherwise remove it and go on.
- **In `handleReadWrite`,** a writable key whose attachment is the `Logger` calls the logger's `write`. Any other writable key calls `continueWrite`.
:::

:::check id=exam-20a-q3-q4
A student only replaced the `FileOutputStream` with a non-blocking `FileChannel`. In his answer, `log` is not synchronized, and writes `msg` straight to the channel. He got half the points. What is wrong?

- [ ] A `FileChannel` cannot be used without a selector
- [x] Two threads may write to the file at the same time, and a non-blocking `write` may write only a part of the bytes, so not everything reaches the log
- [ ] The selector thread still becomes blocked while the disk is busy
- [ ] Every message is now written to the file twice

The full solution had to meet four demands:

- No thread becomes blocked because of the log.
- Two threads never write to the log file at the same time.
- All the bytes are written to the log file.
- A write to the file is tried only when the file is ready for writing.

The student's version meets only the first. A non-blocking `write` writes zero or more bytes, not necessarily the whole array.
:::
:::

:::problem id=exam-24a-q3 title="Communication threads" source="materials/exams/24-a.pdf" kind=exam solution_origin=derived
A student wants to make the reactor's communication faster. He changes `handleReadWrite` so that the reading and the writing are done by two extra threads.

```java
class Reactor {
    ExecutorService communicationThreads = Executors.newFixedThreadPool(2);
    ActorThreadPool<NonBlockingConnectionHandler> pool;    // the worker threads

    private void handleReadWrite(SelectionKey key) {       // selector thread
        NonBlockingConnectionHandler handler = (NonBlockingConnectionHandler) key.attachment();
        if (key.isReadable()) {
            communicationThreads.submit(() -> {
                Runnable task = handler.continueRead();
                if (task != null)
                    pool.submit(handler, task);
            });
        }
        if (key.isWritable()) {
            communicationThreads.submit(() -> {
                handler.continueWrite();
            });
        }
    }
}
```

The rest of the reactor is unchanged:

```java
// class NonBlockingConnectionHandler
public Runnable continueRead() {
    // chan.read(buf), buf.flip(), and then returns the task for a worker thread:
    // decode the bytes with the client's encoder-decoder, process each message,
    // writeQueue.add(response), reactor.updateInterestedOps(chan, OP_READ | OP_WRITE)
}

public void continueWrite() {
    while (!writeQueue.isEmpty()) {
        ByteBuffer top = writeQueue.peek();
        chan.write(top);
        if (top.hasRemaining()) return;
        writeQueue.remove();
    }
    if (writeQueue.isEmpty())
        reactor.updateInterestedOps(chan, SelectionKey.OP_READ);
}

// class Reactor
void updateInterestedOps(SocketChannel chan, int ops) {
    SelectionKey key = chan.keyFor(selector);
    if (Thread.currentThread() == selectorThread) key.interestOps(ops);
    else {                                   // any other thread leaves a task for the selector thread
        selectorTasks.add(() -> key.interestOps(ops));
        selector.wakeup();
    }
}
```

```java
class ActorThreadPool<T> {
    // runs the tasks of one actor one at a time, in the order they were submitted
    public void submit(T actor, Runnable task) { ... }
}
```

**From Java's documentation:**

- **`SocketChannel` is thread-safe:** two threads never read from the channel at the same moment, two threads never write to it at the same moment, and one thread may read while another writes.
- **`ByteBuffer` is not thread-safe.**

:::check id=exam-24a-q3-q1
Which of these are real problems of the student's change?

- [x] Two communication threads run `continueRead` for the same client, and their two tasks enter the worker pool in the opposite order. Bytes of different messages get mixed, or whole messages are executed in reverse order
- [x] Two communication threads run `continueWrite` for the same client. Both `peek` the same buffer, the first writes all of it, the second writes nothing, and both call `remove`. The next response is deleted before it was sent
- [ ] Two communication threads call `chan.read` at the same moment, and the bytes inside the `SocketChannel` get corrupted
- [x] One thread is inside `chan.write(top)` while another calls `top.hasRemaining()` on the same `ByteBuffer`, which is not thread-safe, so the result may be wrong
- [ ] The clients are now served in an unfair order

- **The change opens new parallel runs:** two `continueRead` calls on one client, two `continueWrite` calls on one client, and one of each together.
- **`SocketChannel` itself is safe.** The damage is around it: the order of the tasks, the shared `ByteBuffer`, and the double `remove`.
- **Unfairness was not accepted as an answer.** Scheduling can be unfair in the original reactor too.
:::

:::check id=exam-24a-q3-q2
One more problem involves a worker thread. A communication thread, which is not the selector thread, runs `continueWrite` and sends all the responses. Right after it sees that `writeQueue` is empty, a worker adds a new response, and leaves its task for the selector thread. Only then does the communication thread leave its own task.

The selector thread runs the two tasks in the order they were added: first the change to {{=both OP_READ and OP_WRITE|OP_READ only}}, and then the change to {{=OP_READ only|both OP_READ and OP_WRITE}}.

In the end the channel is registered for {{=OP_READ only, and the new response is not sent|OP_READ and OP_WRITE, and the response is sent|nothing, and the client is disconnected}}.

- **In the original reactor** `continueWrite` runs on the selector thread, which changes the registration at once. A worker's change is a task that runs later, so the final state is `OP_READ | OP_WRITE`.
- **Here both changes are tasks,** and the wrong one can be the last. The selector thread goes back to sleep in `select`, and the response waits in the queue.
:::

:::check id=exam-24a-q3-q3
The exam asks to fix the code, and to keep the two extra threads. Which fix solves all the problems?

- [ ] Make `communicationThreads` an `ActorThreadPool` of two threads, with the handler as the actor, and change nothing else
- [ ] Add `synchronized` to the methods `continueRead` and `continueWrite`
- [x] Make `communicationThreads` an `ActorThreadPool` of two threads, with the handler as the actor. Also synchronize on `writeQueue` the end of `continueWrite`, and the worker's lines that add a response and update the interest set
- [ ] Give all the reading and writing back to the selector thread, and remove the two threads

- **The actor pool** solves the first problems: two communication tasks of the same handler never run together, and they run in order.
- **It does not solve the problem with the worker,** because the worker and the communication thread are in two different pools. So the check "is the queue empty" with its change to `OP_READ`, and the worker's "add a response" with its change to `OP_READ | OP_WRITE`, must both be inside `synchronized (writeQueue)`.
- **`synchronized` on the two methods** still lets the two tasks reach the worker pool in the opposite order.
:::

:::check id=exam-24a-q3-q4
Another student suggests, instead of that fix, to leave only one thread in `communicationThreads`. Does this solve the problems?

- [ ] Yes. All the problems came from two threads working on the same client
- [x] No. The problem between a worker thread and a communication thread that is not the selector thread remains
- [ ] No. One thread can still run `continueRead` twice at the same moment
- [ ] Yes. With one thread, the communication thread is the selector thread again

- **One communication thread** removes the runs of two `continueRead` or `continueWrite` calls on one client.
- **But that thread is still not the selector thread.** Its change to `OP_READ` is still a task, and it can still land after a worker's change to `OP_READ | OP_WRITE`.
- **The graders stressed this:** it is a basic point about how the reactor's mechanism works.
:::
:::

To sum up, a general server is a protocol (an encoder-decoder and a messaging protocol) plus a concurrency model. The reactor gives one communication thread all the non-blocking I/O, gives the worker threads only the processing of messages, and uses the actor thread pool so that two tasks of the same client never run at once.

- **Next:** [The command-invocation server](topic:serialization) uses the same reactor with a protocol whose messages are Java objects.
