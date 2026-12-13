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
Line 4 sent only 3 bytes. What should the server do now?

- [ ] Flip the buffer again, then write.
- [x] Keep the buffer and write again later, without flipping.
- [ ] Clear the buffer, because the reply is gone.

- **One byte is left:** `position` is 3 and `limit` is 4. The next write sends the `G`.
- **A second `flip` is a bug:** the server would send `PON` again and never send the `G`.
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

- [ ] No, a fixed pool finishes tasks in submission order.
- [ ] Yes, the selector thread may submit the bid first.
- [x] Yes, two workers may run the tasks, and the bid's first.
- [ ] No, tasks that share a handler never run together.

- **The selector thread submits in order.** The problem starts after that.
- **An ordinary pool does not know** that both tasks belong to one client, so the scheduler decides which runs first.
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
While R1 is running, a second client sends `BID vase 15`. The selector thread submits it as R3, with that client's handler as the actor. Which are true in version B?

- [ ] R3 waits until R1 and R2 are done.
- [x] R3 can run at the same time as R1.
- [x] The selector thread only submits tasks and never runs the protocol.
- [ ] R2 may run before R1 if a worker is free.

- **Order is kept inside one actor only.** Tasks of different actors run at the same time.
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
A student deletes line B. All replies were sent, and no client is sending. What does the selector thread do?

- [ ] It blocks forever, even when a client sends.
- [ ] It sends the last reply again and again.
- [x] It spins, waking again and again with nothing to send.
- [ ] It closes the channel.

- **An idle channel is almost always ready for writing.** With `OP_WRITE` still set, `select` never blocks and burns a CPU core.
- **Line B is the cure:** once the queue is empty, watch only for reading.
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
When should the selector watch a channel for writing?

- [ ] For the whole life of the connection.
- [x] Only while unsent bytes wait in the write queue.
- [ ] Only while the client is sending.
- [ ] Never, because a direct write always sends everything.

- **Turn it on** when a reply is queued, and **off** once the last byte was written.
- **A non-blocking write may send only a part,** so someone must say when there is room for the rest.
:::

:::check id=ps11-write-interest-q4
A worker thread calls `send(reply)` itself, while the selector thread is inside `select`. Which are true?

- [x] The write queue is shared, so it must be thread-safe.
- [x] The worker's change of interest set may block.
- [ ] Deleting line B is the right fix.
- [x] Better: the worker asks the selector thread to make the change.

- **Only the selector thread should change registrations.** Others leave it a task and wake it with `wakeup`.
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
What must the client do before messages from the topic can reach it?

- [ ] Subscribe first, then open the STOMP session.
- [x] Open the session, wait for `CONNECTED`, then subscribe.
- [ ] Send a `MESSAGE` frame to the topic first.
- [ ] Only subscribe, because the TCP socket is already connected.

- **A TCP connection is not a STOMP session.** The client opens the session with `CONNECT`, then sends `SUBSCRIBE`.
- **`MESSAGE` is sent only by the server.**
:::

:::check id=ps10-stomp-q2
The client sends the `SUBSCRIBE` frame. Which are true?

- [x] If subscribing fails, the server answers with `ERROR`.
- [ ] The server rejects headers that come in another order.
- [x] Later messages to the topic reach this client.
- [ ] On success, the server sends `CONNECTED` again.

- **After an `ERROR` frame** the server closes the connection.
- **Header order does not matter,** and `CONNECTED` answers only `CONNECT`.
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
The client wants to leave, and to be sure everything it sent was processed. It sends `DISCONNECT` with a receipt number. What does it wait for before closing the socket?

- [ ] A second `CONNECTED` frame.
- [x] A `RECEIPT` frame with the same number.
- [ ] An `ERROR` frame that ends the session.
- [ ] Nothing, it may close right away.

- **The receipt asks the server to confirm the frame.**
- **A client that just closes** cannot know that the server got everything it sent.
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
Which are true about this decoder and the design?

- [x] A message may contain newlines.
- [x] The rule for `/leave` belongs in the protocol.
- [ ] It returns a message right after reading the length.
- [ ] Half a message from one read is lost.

- **The encoder-decoder handles framing;** the protocol handles meaning.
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

Ann's bytes `ANS` arrive. Then Ben's bytes `QUIT;` arrive, before the rest of Ann's message. What happens to Ben?

- [ ] He gets his score, because clients are kept apart.
- [x] He gets no score, because his bytes join Ann's.
- [ ] His message waits for the next semicolon.

- **The decoder still holds Ann's `ANS`,** so it returns `ANSQUIT`, which the protocol does not know.
- **So each client needs its own decoder.**
:::

:::check id=prac-reactor-factories-q3
The server is started correctly:

```java
new QuizServer(7000, () -> new QuizProtocol(), () -> new SemicolonDecoder()).serve();
```

Three clients connect, and each sends 10 messages. Which are true?

- [x] Three protocol objects are created, one per client.
- [ ] Thirty protocol objects are created, one per message.
- [x] Every client has its own score.
- [ ] One shared protocol works too, because `score` is private.

- **The server calls the factory once per accepted client,** and each call creates a new object.
- **`private` hides a field from other classes.** It does not give each client a copy.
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
A connected client is silent for ten minutes in mid-conversation. Which are true?

- [x] In model 3, a pool thread stays blocked on it.
- [ ] In model 3, the thread is freed between messages.
- [x] In model 4, no thread waits for this client.
- [ ] In model 4, one pool thread is blocked reading it.
- [x] In model 4, pool threads move on to other clients.

- **Model 3:** a task is a whole conversation, so the thread stays with its client.
- **Model 4:** only the communication thread touches sockets, without blocking, and a task is one message.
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
Which steps belong to changing the reactor from TCP to UDP?

- [ ] Keep the acceptor, to accept each new client.
- [x] Remove the server socket, the client sockets, and the acceptor.
- [x] Register one datagram channel, with one handler for everyone.
- [x] Drop the tokenizer that finds message boundaries.

- **UDP has no connections,** so there is nothing to accept.
- **A datagram arrives as one whole message,** so no framing is needed.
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

- [ ] Every message arrives, but each client needs a socket.
- [x] Cheaper communication, but messages may be lost or reordered.
- [ ] Order is kept, but each message needs a handshake.
- [ ] Faster accept, but messages may be merged.

- **The gain:** no connection and no resending.
- **The price:** a message may be lost, or arrive out of order.
:::

:::check id=exam-15a-q3-q4
Which are true?

- [x] One TCP socket cannot serve all the clients.
- [ ] A UDP channel per client would be faster.
- [x] More channels would not help one I/O thread.
- [x] Over UDP, message order need not be kept.

- **A TCP connection is between exactly two sockets.**
- **One thread does all the reading and writing,** and UDP promises no order to begin with.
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
Client A has moved far more bytes than client B. Which scenario shows that A can still be served first?

- [ ] The executor compares byte counts and prefers the larger.
- [ ] A pool thread skips B's task and takes A's.
- [x] Both are ready, and the selector loop handles A first.
- [ ] A's task never leaves the executor.

- **The selector thread reads A first,** so A's task enters the first-in, first-out queue first.
- **The same scenario works for "more handled requests".**
:::

:::check id=exam-16b-q3-q2
Tasks are put in the executor by {{=the selector thread only|the pool threads|one thread per client}}.

Their order is decided by {{=the order of the ready keys|each client's byte count|each client's request count}}.

The reactor never takes into account {{=what happened in the past|which clients are ready|which handler owns a key}}.

- **Tasks are submitted as the selector thread walks the ready keys,** with no history kept.
:::

:::check id=exam-16b-q3-q3
Now fix it, so that the executor serves first the client that used the server less.

The executor's queue should be {{=a priority queue|a first-in, first-out queue|a stack}}.

The task with the highest priority belongs to the client with {{=the fewest handled requests|the most handled requests|the oldest connection}}.

To count bytes sent, `write` adds {{=the number of bytes actually written|the size of the whole buffer|the number of waiting replies}}.

- **The priority comes from the tasks' `compareTo`,** which compares bytes or handled requests.
- **A non-blocking write may send only a part,** so only the returned count is right.
- **Each task counts for its own client,** so the order reflects each client's share.
:::

:::check id=exam-16b-q3-q4
The fixed task keeps two counters. Which needs synchronization?

- One counts bytes. It is changed in `read` and `write`, and read when the task is queued.
- One counts handled requests. It is changed in `run`, and read when the task is queued.

- [ ] Both counters.
- [ ] Neither, because each client has its own task.
- [x] Only the request counter.
- [ ] Only the byte counter.

- **The byte counter is used only by the selector thread.**
- **The request counter is changed by a pool thread** and read by the selector thread, so `volatile` or `AtomicInteger` is needed.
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
With the student's design, can the actor pool be replaced by an ordinary fixed thread pool?

- [ ] Yes, messages are already extracted in order.
- [ ] No, two threads would mix bytes in the decoder.
- [x] No, one client's messages may run out of order.
- [ ] Yes, a fixed pool runs tasks one after another.

- **Only the selector thread now uses the decoder,** so no bytes get mixed.
- **Two pool threads may take messages A and B,** and the scheduler may run B first.
:::

:::check id=exam-17a-q3-q3
The reactor needs counters for the two methods. Where should each count be updated in the current code?

Bytes read: {{=right after reading from the socket|when the task is submitted|inside the protocol}}.

Bytes written: {{=after the write, by what it actually sent|when the reply joins the write queue|when the reply is encoded}}.

Messages: {{=after the message was processed|when the decoder finds the message|when the task is submitted}}.

- **Count where the thing really happens.** A queued reply is not yet written.
- **A message counts only after it was executed.**
:::

:::check id=exam-17a-q3-q4
Which are true about implementing the two methods?

- [x] The counters need synchronization, such as `AtomicInteger`.
- [x] The server must remember when it started.
- [ ] Both throughputs divide only by the time.
- [x] The number of pool threads must be saved.

- **Several threads update and read the counters.**
- **Computation throughput is per pool thread,** so it divides by the time and the number of threads.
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

- [x] No, the load is I/O, and workers do no I/O.
- [ ] Yes, the new workers take over some reads and writes.
- [ ] Yes, more processors run the selector thread in parallel.
- [ ] No, extra workers never help any reactor.

- **The load comes from traffic,** so the reads and writes of the selector thread are the heavy part.
- **Workers only run the protocol.**
:::

:::check id=exam-18a-q3-q2
Why does Nahum's proposal work?

- [ ] The protocol work moves to the second selector thread.
- [ ] The second thread takes over accepting clients.
- [x] Reads and writes are split between two threads.
- [ ] Two threads wait on the same selector.

- **Each selector thread does I/O only for its own clients,** with its own `Selector`.
- **Accepting stays on the first thread.**
:::

:::check id=exam-18a-q3-q3
Now implement it. A new client connects.

The listening server socket is registered with {{=only the first selector|both selectors|only the second selector}}.

The client goes to the selector that {{=has fewer registered channels|was used least recently|has no ready events}}.

The second reactor runs protocol tasks on {{=the same worker pool|a second pool of its own|its selector thread}}.

- **The number of keys registered with a selector** tells how many channels it serves.
- **The second reactor only serves clients handed to it.** On a tie the first selector keeps the client.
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

- [x] Each actor has at most one task in the pool.
- [x] The next task starts only after the previous one ends.
- [ ] A fixed thread pool keeps submission order anyway.
- [x] An actor stays marked busy while tasks are pending.

- **One at a time:** a second task of the same actor waits in its queue.
- **In order:** that queue is first in, first out.
- **An ordinary pool** may run two tasks of one client in any order.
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

Why does this go against the idea of the reactor?

- [ ] A pool thread now writes to the channel.
- [ ] The client cannot join a response sent in parts.
- [x] The selector thread waits on one client, stalling the others.
- [ ] Watching for write is never turned off.

- **The selector thread must never wait on one client.**
- **The loop lasts until the channel has room for the whole response.**
:::

:::check id=exam-19a-q3-q4
The server must send `Welcome!` to each client right after accepting it, keeping the division of work. Which solution does that?

- [ ] The accept code writes the text straight to the channel.
- [ ] A pool task asks to write, then queues the reply.
- [x] A pool task builds and queues the reply, then asks to write.
- [ ] The accept code builds the string and only watches for write.

- **The protocol creates the message and the encoder-decoder encodes it,** in a task for the pool.
- **Queue first, then ask for `OP_WRITE`.** The selector thread does the writing.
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
The exam asks: when a request is done, the same thread goes on to the actor's next request, with no new `Runnable`. How should the new loop work?

The thread keeps running tasks while {{=this actor has a pending task|the pool has any waiting task|the actor is marked busy}}.

The actor's queue is read {{=under the lock on the actor|with no lock at all|under the lock of the whole pool}}.

Each task's `run` is called {{=outside the lock on the actor|inside the lock on the actor}}.

When no task is pending, the actor is {{=removed from the busy set|kept in the busy set|removed from the server}}.

- **`complete` now returns the actor's next task,** or nothing when the queue is empty.
- **Running outside the lock** lets the selector thread keep submitting.
- **A busy actor that was never removed** would never get a new thread.
:::

:::check id=exam-19b-q3-q2
Which principle does this new version go against?

- [ ] Order of one client's requests.
- [ ] Mutual exclusion between one client's requests.
- [x] Fairness between clients.
- [ ] Division of work between selector and pool.

- **The thread is not released** between two requests of one actor.
- **A client that keeps sending** can hold a thread and starve the others.
:::

:::check id=exam-19b-q3-q3
Which are true about the code in this problem?

- [x] One write event may send only part of a response.
- [x] One write event may send all the waiting responses.
- [ ] One write event always sends exactly one response.
- [x] Reading the map needs a lock, because others add to it.
- [ ] Only one thread at a time can hold the read lock.

- **`continueWrite` sends until the queue is empty or the channel is full.**
- **Many threads can hold the read lock together.** Only the write lock is exclusive.
- **Reads are common and additions are rare,** so this beats `synchronized`.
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
A shared `logger` is added to the reactor. Each report sits next to the action it reports. Where does each call go?

"connected" goes in {{=handleAccept|continueRead|the worker's task}}.

"read" goes in {{=continueRead|the worker's task|handleAccept}}.

"processed" goes in {{=the worker's task|continueRead|continueWrite}}.

"written" goes in {{=continueWrite|the worker's task|handleAccept}}.

- **Report after the action happened,** not when it was only planned.
- **Three calls run on the selector thread,** and one on a worker thread.
:::

:::check id=exam-20a-q3-q2
After this change, which threads may become blocked, and why?

- [x] The selector thread, because it logs too.
- [x] A worker thread, because it logs too.
- [x] A thread waits while another holds the logger's lock.
- [x] Writing to the file is blocking I/O.
- [ ] Only workers, since the selector thread never blocks.

- **Two reasons:** the synchronized method, and the blocking file write.
- **A blocked selector thread is the worst case:** no client is served.
:::

:::check id=exam-20a-q3-q3
The exam gives a `FileChannel` that works like a socket channel: it can be non-blocking and registered with a selector. No thread may block because of the log.

In the solution, `log` only {{=adds the message to a thread-safe queue|writes the message to the file|waits until the file is ready}}.

The file's channel is watched for {{=writing|reading|accepting}}.

The queued messages are written by {{=the selector thread, when the file is ready|the worker that logged them|a new thread per message}}.

- **It is the same design as the write queue of a client:** others add, the selector thread writes.
- **A partial write stays in the queue** for the next event.
:::

:::check id=exam-20a-q3-q4
A student only swapped in a non-blocking `FileChannel`. His `log` is not synchronized and writes straight to the file. He got half the points. What is wrong?

- [ ] A file channel cannot be used without a selector.
- [x] Writes can collide or be partial, so bytes get lost.
- [ ] The selector thread still blocks on a busy disk.
- [ ] Every message is now written twice.

- **A non-blocking write sends zero or more bytes,** not always the whole message.
- **Two threads must not write at once,** and writes should happen only when the file is ready.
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
Which are real problems of the student's change?

- [x] One client's reads may reach the workers out of order.
- [x] Two writers may remove a response that was never sent.
- [ ] Two reads at once corrupt bytes inside the socket channel.
- [x] Two threads may use one buffer that is not thread-safe.
- [ ] Clients are now served in an unfair order.

- **Two communication threads can now handle the same client at once.**
- **The socket channel itself is safe.** The task order, the shared buffer and the queue are not.
- **Unfairness was not accepted:** the original reactor has it too.
:::

:::check id=exam-24a-q3-q2
One more problem involves a worker thread. A communication thread, which is not the selector thread, runs `continueWrite` and sends all the responses. Right after it sees that `writeQueue` is empty, a worker adds a new response, and leaves its task for the selector thread. Only then does the communication thread leave its own task.

The selector thread runs the two tasks in the order they were added: first the change to {{=both OP_READ and OP_WRITE|OP_READ only}}, and then the change to {{=OP_READ only|both OP_READ and OP_WRITE}}.

In the end the channel is registered for {{=OP_READ only, and the new response is not sent|OP_READ and OP_WRITE, and the response is sent|nothing, and the client is disconnected}}.

- **In the original reactor** `continueWrite` runs on the selector thread, which changes the registration at once. A worker's change is a task that runs later, so the final state is `OP_READ | OP_WRITE`.
- **Here both changes are tasks,** and the wrong one can be the last. The selector thread goes back to sleep in `select`, and the response waits in the queue.
:::

:::check id=exam-24a-q3-q3
The exam asks to fix the code and keep the two extra threads. Which fix solves all the problems?

- [ ] Use an actor pool for the two threads, nothing else.
- [ ] Make the read and write methods synchronized.
- [x] Use an actor pool, and also lock the write queue's updates.
- [ ] Remove the two threads and use the selector thread.

- **The actor pool** keeps one client's communication tasks apart and in order.
- **A worker is in another pool,** so "queue empty, stop writing" and "add reply, start writing" must lock the same queue.
- **Synchronized methods** still let tasks reach the workers in the wrong order.
:::

:::check id=exam-24a-q3-q4
Another student suggests only this instead: keep a single communication thread. Does it solve the problems?

- [ ] Yes, all problems came from two threads per client.
- [x] No, it can still race with a worker thread.
- [ ] No, one thread can still read twice at once.
- [ ] Yes, it is now the selector thread again.

- **One thread stops two reads or two writes at once.**
- **It is still not the selector thread,** so its late change can cancel the worker's request to write.
:::
:::

To sum up, a general server is a protocol (an encoder-decoder and a messaging protocol) plus a concurrency model. The reactor gives one communication thread all the non-blocking I/O, gives the worker threads only the processing of messages, and uses the actor thread pool so that two tasks of the same client never run at once.

- **Next:** [The command-invocation server](topic:serialization) uses the same reactor with a protocol whose messages are Java objects.
