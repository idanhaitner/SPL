---
id: reactor
title: Server design and the reactor
blurb: "The protocol and the general server, four concurrency models, the reactor, and the actor thread pool."
sources:
  - "materials/notes/lecture-notes.pdf"
  - "materials/lectures/lecture-10-networking.pptx"
  - "materials/sessions/ps-09.pptx"
  - "materials/lectures/lecture-11-reactor.pptx"
  - "materials/sessions/ps-10.pptx"
  - "materials/sessions/ps-11.pptx"
  - "materials/exams/exam-2015-a.pdf"
  - "materials/exams/exam-2015-a-solution.pdf"
  - "materials/exams/exam-2016-b.pdf"
  - "materials/exams/exam-2016-b-solution.pdf"
  - "materials/exams/exam-2017-a.pdf"
  - "materials/exams/exam-2017-a-solution.pdf"
  - "materials/exams/exam-2018-a.pdf"
  - "materials/exams/exam-2018-a-solution.pdf"
  - "materials/exams/exam-2018-b.pdf"
  - "materials/exams/exam-2018-b-solution.pdf"
  - "materials/exams/exam-2019-a.pdf"
  - "materials/exams/exam-2019-a-solution.pdf"
  - "materials/exams/exam-2019-b.pdf"
  - "materials/exams/exam-2019-b-solution.pdf"
  - "materials/exams/exam-2020-a.pdf"
  - "materials/exams/exam-2020-a-solution.pdf"
  - "materials/exams/exam-2020-b.pdf"
  - "materials/exams/exam-2020-b-solution.pdf"
  - "materials/exams/exam-2024-a.pdf"
  - "materials/exams/exam-2024-a-solution.pdf"
  - "materials/exams/exam-2024-b.pdf"
  - "materials/exams/exam-2024-b-solution.pdf"
  - "materials/exams/exam-2024-c.pdf"
  - "materials/exams/exam-2024-c-solution.pdf"
---

In [Communication between processes](topic:networking) you wrote a first server, the print server. It accepts a client over TCP, reads the lines the client sends, and prints them. It works, but two decisions are fixed deep inside its code. The first is its **language**: a message is a line, and the server prints it. The second is **how many clients it talks to**: one at a time.

A real server needs to change both decisions without being rewritten. A chat server and a price server speak different languages, but both accept clients and move bytes. And a server with 10,000 clients cannot work the way a server with 3 clients does. This chapter solves that one problem: **how to build a server whose language and whose way of handling many clients are both replaceable parts.**

The chapter is long, because the last design, the **reactor**, is the hardest piece of code in the course. We build it in layers, and each layer is small:

1. **The protocol.** The server's language, split into two interfaces, and a general server that receives them as parameters.
2. **Four concurrency models.** A single thread, a thread per client, a thread pool, and the reactor. Each one fixes a problem of the one before.
3. **The reactor's tools.** Non-blocking I/O, the selector, and the `ByteBuffer`.
4. **The reactor's code,** method by method, and one message followed through it step by step.
5. **Synchronization in the reactor.** The races that appear, the actor thread pool that keeps one client's messages in order, and the rule that only one thread touches the selector.
6. **The full code,** all the classes together, ready to run.

## The protocol

Two processes that talk need a shared language. A **protocol** is that language: the rules of their conversation.

### Five parts of a protocol

Think of two people who exchange letters. They must agree on an alphabet, on where a letter ends, on what a letter may contain, on what to do when one arrives, and on who writes when. A protocol fixes the same five things for two processes.

| Part | Question it answers | In the print server |
| --- | --- | --- |
| **Encoding** | How does a message become bytes? | Java's `getBytes` |
| **Framing** | Where does one message end in the byte stream? | A newline |
| **Syntax** | What is inside a message? | One string |
| **Semantics** | What should happen when a message arrives? | Print it |
| **Synchronization** | Which messages may come in which order? | Any, at any time |

Framing deserves a second look. TCP delivers a **stream of bytes**, not messages. If the client sends `hi` and then `bye!`, the server may receive `hi\nby` in one read and `e!\n` in the next. Only the framing rule (here, "a message ends at a newline") tells the server where each message stops.

A richer example is a **price server**, which answers questions about prices in stores.

- **Encoding:** strings in UTF-8.
- **Framing:** the first two bytes of every message give its length.
- **Syntax and semantics:** `QUERY product` is answered with `[<store price> ...]`, and `BUY product store` is answered with `SUCCESS` or `FAIL`.
- **Synchronization:** a client may not `BUY` a product before it sent `QUERY` for its price.

HTTP, which browsers and web servers speak, is one more protocol. So is STOMP, the protocol of the assignment, which closes this section.

### Splitting a protocol into two jobs

Picture the mail room of an office with two workers. The first one only **opens envelopes**: she knows where one letter ends and the next begins, and she turns paper into readable text. She does not care what the letters say. The second one only **reads the letters and decides what to answer**. He never touches an envelope.

The general server splits a protocol in the same way, into two interfaces. Each one can then be replaced without touching the other.

| Interface | Its job | Parts of the protocol |
| --- | --- | --- |
| `MessageEncoderDecoder` | Bytes to messages, and messages to bytes | Encoding and framing |
| `MessagingProtocol` | What to do with a message, and when the conversation ends | Syntax, semantics, synchronization |

### The encoder-decoder

The first interface has two methods. Look at what `decodeNextByte` returns: it receives **one byte**, and answers with a whole message only when that byte completed one.

```java
public interface MessageEncoderDecoder<T> {
    byte[] encode(T message);
    T decodeNextByte(byte nextByte);   // a message when one is complete, else null
}
```

`T` is the type of a message, for example `String`. `encode` is used when the server sends, and `decodeNextByte` when it receives.

For the print protocol a message is a line. Notice the field `bytes` in the next class: it is where the decoder keeps the part of a message that has arrived so far.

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

`encode` adds the newline, so the receiver can find the end. `decodeNextByte` collects bytes until a newline arrives, and then returns everything it collected as one string.

Follow it on the example from before. The client sends `hi` and then `bye!`. The bytes arrive in two reads: first `h i \n b y`, and later `e ! \n`.

| Step | Byte | Returns | `bytes` after the call |
| --- | --- | --- | --- |
| 1 | `h` | `null` | h |
| 2 | `i` | `null` | h i |
| 3 | `\n` | `"hi"` | empty |
| 4 | `b` | `null` | b |
| 5 | `y` | `null` | b y |
| | (the first read ends here) | | b y |
| 6 | `e` | `null` | b y e |
| 7 | `!` | `null` | b y e ! |
| 8 | `\n` | `"bye!"` | empty |

Between step 5 and step 6 some time passes, and the half message `by` waits inside the decoder. That is the reason the decoder works byte by byte and keeps a field: **a read can end in the middle of a message, and nothing may be lost.**

### The messaging protocol

The second interface handles the meaning. It receives a **whole message**, and it never sees bytes.

```java
public interface MessagingProtocol<T> {
    T process(T msg);           // the reply, or null for none
    boolean shouldTerminate();
}
```

`process` does what the message asks and returns the reply, or `null` when there is nothing to answer. `shouldTerminate` tells the server when the conversation is over.

For the print protocol, the meaning of a message is "print me", and the message `bye!` ends the conversation:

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

This protocol never replies, so `process` always returns `null`. Its field `shouldTerminate` remembers whether `bye!` has arrived. Like the decoder, the protocol object **keeps the state of one conversation**.

### The connection handler

Now something has to connect the two interfaces to a socket. A `ConnectionHandler` runs one conversation with one client. Its fields are the client's `Socket`, one encoder-decoder, and one protocol object. Its `run` method is one loop, and each line of the loop is one of the jobs we met:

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

The loop reads one byte from the socket and gives it to the decoder. Most of the time the decoder answers `null`, and the loop reads the next byte. When the decoder returns a message, the protocol processes it, and a reply, if there is one, is encoded and written back. The loop ends when the protocol says the conversation is over, or when `read` returns a negative number, which means the client closed the connection.

With the print protocol and the bytes `h i \n b y e ! \n`, the handler prints `hi` after the third byte, and leaves the loop after the last byte, because `bye!` made `shouldTerminate()` true.

One line in this loop will matter a lot later: `in.read()` **blocks**. While the client is silent, the thread that runs this loop is stuck inside `read` and can do nothing else.

### The base server and its factories

The last piece accepts clients and gives each one a connection handler. Look at what the constructor of the handler receives: not a protocol, but the result of `protocolFactory.get()`.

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

The server waits in `accept` for a client, builds a handler for it, and runs the conversation. The protocol and the encoder-decoder are parameters of the server. They are passed as **factories**: objects of type `Supplier`, whose `get()` method creates a new object on every call.

Why factories, and not simply one protocol object and one decoder? Because each of them keeps the state of **one** conversation. Suppose two clients shared one line decoder:

| Step | What arrives | The shared decoder holds |
| --- | --- | --- |
| 1 | Client A sends `he` | h e |
| 2 | Client B sends `yo\n` | The decoder returns `"heyo"` |
| 3 | Client A sends `llo\n` | The decoder returns `"llo"` |

Nobody sent `heyo` or `llo`. The same happens with a shared protocol: one client's `bye!` would end everyone's conversation. So the server asks the factory for a **fresh pair of objects for every client**.

Some data should be shared, for example the server's database, which all the clients work on. Such an object is created once, it must be thread-safe, and the factory hands the same one to every new protocol: `() -> new DBProtocol(db)`.

With all the pieces in place, the whole print server is one statement:

```java
new BaseServer(7000,
               () -> new PrintingProtocol(),
               () -> new LineMessageEncoderDecoder()).serve();
```

To get a different server, pass different factories. The code of `BaseServer` and of `ConnectionHandler` does not change.

### STOMP, the protocol of the assignment

STOMP is a text protocol that runs over a reliable stream such as TCP. The two sides exchange **frames**. Here is one frame, which sends the text `hello topic a` to a destination:

```text
SEND
destination:/topic/a

hello topic a
^@
```

A frame is read from top to bottom:

- **The first line** is the command.
- **Then zero or more headers,** one `name:value` on each line.
- **Then an empty line, and the body.** Only `SEND`, `MESSAGE`, and `ERROR` frames may have a body.
- **The frame ends with the null character** `'\0'`, written `^@`. That is STOMP's framing rule.

In the words of this chapter: an encoder-decoder for STOMP collects bytes until it sees `'\0'`, and a protocol for STOMP looks at the command and the headers and decides what to do. These are the frames:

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

Two rules complete the picture. If the server cannot create a subscription, it must send `ERROR` and close the connection. And a client does not leave by simply closing the socket, because then it cannot know that the server received all its frames. It sends `DISCONNECT` with a `receipt` header, waits for the `RECEIPT`, and only then closes the socket.

### Recap: the protocol layer

- A protocol fixes encoding, framing, syntax, semantics, and synchronization.
- `MessageEncoderDecoder` turns bytes into messages, one byte at a time, and keeps an unfinished message in its fields.
- `MessagingProtocol` receives whole messages, returns replies, and says when the conversation ends.
- A `ConnectionHandler` joins the two with one client's socket.
- The server gets **factories**, because every client needs its own decoder and its own protocol.

## Serving many clients: three simple models

Look again at `serve` in the base server. It calls `handler.run()` itself. That call returns only when the whole conversation is over, so the server talks to **one client at a time**. How a server divides its attention between clients is called its **concurrency model**, and it should be a parameter too.

### Making the model replaceable

The change is small. The line that runs the handler becomes a call to an abstract method, `execute`:

```java
abstract class BaseServer {
    abstract protected void execute(ConnectionHandler handler);

    public void serve() {
        ...
        execute(handler);      // instead of handler.run()
    }
}
```

Each concurrency model is now a small subclass that says what `execute` does with a new handler.

To compare the models we use one picture for the whole chapter: **a bank branch**. Customers are the clients. A clerk is a thread. A customer's whole visit, from the first question to "goodbye", is a conversation. And remember that customers are slow: most of a visit passes while the customer looks for a document or thinks, and the clerk just sits and waits.

### Model 1: a single thread

The branch has one clerk. She serves one customer for the whole visit, and everyone else stands outside.

In code, the server's own thread runs the conversation:

```java
protected void execute(ConnectionHandler handler) {
    handler.run();
}
```

Follow two clients, A and B, who connect one after the other.

| Step | Client A | Client B | The server's thread |
| --- | --- | --- | --- |
| 1 | Connects | | Accepts A, enters `handler.run()` |
| 2 | Sends a message | Connects | Processes A's message. B is not accepted yet |
| 3 | Thinks for a minute | Sends a message | Blocked in `read`, waiting for A |
| 4 | Says `bye!` | Still waiting | Leaves `run`, accepts B at last |

In step 3 the server does nothing at all, and B still gets no service. The model is simple and needs no extra resources, but only one client is served at a time. It fits a trivial protocol with few clients, such as a time server, where a "conversation" is one short answer.

### Model 2: a thread per client

The bank hires **a new clerk for every customer who walks in**, and the clerk leaves when the customer does.

In code, each handler gets a new thread:

```java
protected void execute(ConnectionHandler handler) {
    new Thread(handler).start();
}
```

Now the server's thread returns to `accept` at once, and every client is served at the same time. The same two clients:

| Step | Client A | Client B | Threads |
| --- | --- | --- | --- |
| 1 | Connects | | A new thread T-A runs A's conversation |
| 2 | Thinks for a minute | Connects | T-A is blocked in `read`. A new thread T-B serves B |
| 3 | | Sends a message | T-B processes it at once |

B no longer waits for A. The price appears when the number of clients grows.

- **It is wasteful.** Creating a thread is expensive, each thread needs a fair amount of memory, and a thread is never reused. And the thread is blocked most of the time, waiting for its client.
- **It does not scale.** With 1,000 clients the server needs 1,000 threads. With many thousands it runs out of resources and crashes.

So this model fits only when the number of clients is small and bounded.

### Model 3: a thread pool

The bank keeps **a fixed number of clerks**. Each clerk serves one customer from start to finish, and then calls the next customer from the line.

A fixed set of threads that keep running and take tasks from a queue is called a **thread pool**. Java provides it as `ExecutorService`. The server creates the pool once and hands every handler to it:

```java
ExecutorService pool = Executors.newFixedThreadPool(numThreads);

protected void execute(ConnectionHandler handler) {
    pool.submit(handler);
}
```

Inside, a pool is the producers-consumers design from [Waiting for a condition](topic:waiting): a queue of tasks, and threads that loop on `taskQueue.remove().run()`. `submit` adds a task to the queue, and a free thread takes it.

The pool fixes both problems of model 2. The number of threads is under control, and threads are reused. This is how the bank branch you know works, and how most real systems work.

### What is still wrong with the pool

Take a pool of **2** threads and three clients. A and B connect first. C connects a moment later and sends a message immediately.

| Step | Client A | Client B | Client C | The pool |
| --- | --- | --- | --- | --- |
| 1 | Connects | Connects | | Thread 1 serves A, thread 2 serves B |
| 2 | Thinks | Thinks | Connects, sends a message | Both threads are blocked in `read`. C's handler waits in the queue |
| 3 | Still thinking | Still thinking | Waits | Nothing happens |
| 4 | Says `bye!` | | Waits | Thread 1 is free, and starts C's conversation |

Step 3 shows two separate problems.

**Utilization.** Both threads are busy, and both do nothing. A thread serves a whole conversation, and spends most of it blocked on its client's socket. Meanwhile a client with real work waits.

**Fairness.** A and B get full service for as long as they like. C gets none at all until one of them leaves. With 2 threads and 100 clients, 2 clients are served and 98 wait.

In the bank: every clerk is busy with a customer who is searching through a bag, and the line does not move.

### Recap: the first three models

- The concurrency model is the method `execute`: what the server does with a new connection handler.
- **A single thread:** simple, one client at a time.
- **A thread per client:** everyone is served, but thousands of threads exhaust the server.
- **A thread pool:** a bounded number of reused threads, but a thread is tied to one client for a whole conversation.
- The pool's two open problems are **utilization** (threads blocked on silent sockets) and **fairness** (some clients get everything, the rest nothing).

## The reactor: the idea

The fourth model, the **reactor**, keeps the thread pool and fixes its two problems.

### Two changes to the pool

Go back to the bank. The clerks wasted their time because each clerk was tied to one slow customer. So reorganize the branch.

- **One receptionist** stands at the front desk, and she is the only one who talks to customers. She takes each form the moment a customer hands it over, and she hands each answer back.
- **The clerks sit in a back room.** They never see a customer. A clerk takes one form, works out the answer, gives it to the receptionist, and takes the next form, which may belong to a different customer.

No clerk ever waits for a customer, so the clerks are always doing real work. And a customer with ten forms does not hold a clerk for the whole visit: after each form, the clerk is free for someone else.

The same two changes in the server:

- **Fairness: a task is one message, not one conversation.** A pool thread processes one message of a client, and then it is free to take a message of any other client.
- **Utilization: one thread does all the I/O.** A single **communication thread** reads from all the clients and writes to all of them. The pool threads, called **workers**, only process messages in memory, so they never block on a socket.

This is an **event-driven** server: many connections, and few threads. A reactor with a pool of 10 workers runs 11 threads, whether 5 clients are connected or 50,000.

### A thread that must never wait

The communication thread has a lot to do: accept new clients, read from every client, and write to every client. Recall that `in.read()` blocks while the client is silent. If the communication thread blocked on one silent client, all the other clients would wait. A receptionist who stares at one customer until he finds his document is serving nobody.

So the communication thread needs two tools.

**Tool 1: non-blocking I/O.** Java's NIO library has **channels**, which can be switched to a non-blocking mode. In that mode no call ever waits:

| Call | Blocking mode | Non-blocking mode |
| --- | --- | --- |
| `accept` | Waits for a client | Returns a new client, or `null` if nobody is connecting |
| `read` | Waits for at least one byte | Reads what has already arrived, possibly nothing |
| `write` | Waits until everything is sent | Sends what fits now, possibly nothing |

**Tool 2: a selector.** Non-blocking calls alone are not enough. With 10,000 clients, the thread would have to ask every one of them, again and again, "anything for me?", and almost always the answer would be no. That is busy waiting.

Picture a board with one small lamp for each customer. A lamp turns on when its customer has something to hand over. The receptionist does not walk around asking. She sleeps next to the board, and a bell wakes her when any lamp turns on. A **`Selector`** is that board: the communication thread asks it to wake the thread when some client is ready.

![The reactor loop: one selector thread, ready keys, and a pool only for protocol work](../../web/public/figures/reactor-loop.svg)

### Events, keys, and attachments

The selector reports three kinds of **events**:

| Event | Means |
| --- | --- |
| `OP_ACCEPT` | A new client is connecting |
| `OP_READ` | At least one byte has arrived from a client |
| `OP_WRITE` | There is room to send at least one byte to a client |

Four facts about the selector are used in all the code that follows.

**Registering.** A channel is **registered** with the selector, together with the events to watch for it. The set of watched events is called the channel's **interest set**. The registration is recorded in an object called a `SelectionKey`.

**The attachment.** A registration can carry an **attachment**: any object, which the selector hands back when an event happens on that channel. The reactor attaches the client's connection handler. So when the selector says "this channel is readable", the handler of that client comes with it.

**The events are bit flags.** `OP_READ` is 1, `OP_WRITE` is 4, and `OP_ACCEPT` is 16. Flags are joined with `|`: the value `OP_READ | OP_WRITE` is 5, and it means "watch both". A flag is tested with `&`: the expression `ops & OP_READ` is not 0 exactly when the read flag is on. For example, with `ops = 5`, `ops & OP_READ` is 1 (on), and with `ops = 4` it is 0 (off).

**`select()`.** This call blocks until at least one registered channel has an event it is watched for. The selector keeps three sets of keys: all the registered keys, the **selected** keys (those with a ready event now), and the cancelled keys.

:::definition id=def-reactor title="Java NIO pieces of the reactor" source="materials/lectures/lecture-11-reactor.pptx"

- **`Selector`:** the Java NIO object that the reactor's thread waits on. `select` returns when at least one registered channel is ready, and the thread then handles the ready channels.
- **`ServerSocketChannel` and `SocketChannel`:** the server and client channels. They can be made non-blocking with `configureBlocking(false)`.
- **`SelectionKey`:** the record of one channel's registration with the selector. Its interest set says which operations to watch (`OP_ACCEPT`, `OP_READ`, `OP_WRITE`), and `readyOps()` says which of them are ready now.
- **`ByteBuffer`:** a block of memory that data is read into and written out of.
:::

### Recap: the idea of the reactor

- A pool task handles **one message**, so workers move between clients. That gives fairness.
- **One communication thread** does all the accepting, reading, and writing, so workers never block on a socket. That gives utilization.
- Non-blocking channels make sure the communication thread never waits for one client.
- The **selector** lets it sleep until some channel has an event: `OP_ACCEPT`, `OP_READ`, or `OP_WRITE`.
- Each registration is a `SelectionKey` with an interest set and an attachment, the client's handler.

## ByteBuffer: the reactor's unit of data

One more tool is needed before the code. In NIO, a channel does not read into a plain array. All the reading and writing goes through an object called a `ByteBuffer`. Its rules are simple, but they cause many bugs, so we learn them slowly.

### Three indexes

`ByteBuffer.allocate(n)` creates a buffer of `n` bytes, and `ByteBuffer.wrap(bytes)` creates one around an existing array.

Think of a row of numbered boxes, and two markers that slide along it. A `ByteBuffer` keeps three numbers:

- **`capacity`** is the number of boxes. It never changes.
- **`position`** is the box where the next byte will be put, or taken from.
- **`limit`** is where the work must stop. Boxes at `limit` and after it are not touched.

It always holds that `0 <= position <= limit <= capacity`. The bytes "in play" are the ones from `position` up to `limit`. The method `hasRemaining()` is true while `position < limit`.

### Filling a buffer, and flip

A buffer is used in two modes. First it is **filled**: `channel.read(buf)` and `buf.put(...)` store bytes at `position`, and move `position` past them. Then it is **drained**: `buf.get()` and `channel.write(buf)` take bytes from `position`, and move `position` past them.

Both modes use the same marker, `position`, and that is the trap. After filling, `position` points to the **end** of the data. To take the data out, the markers must be moved first. That is what `flip` does: it sets `limit` to the current `position`, and then sets `position` to 0.

Follow a buffer of 8 boxes while the five bytes of `ping\n` are read into it and taken out again.

| Step | Action | `position` | `limit` | Bytes in play |
| --- | --- | --- | --- | --- |
| 1 | `ByteBuffer.allocate(8)` | 0 | 8 | 8 empty boxes, ready to be filled |
| 2 | `channel.read(buf)` stores `ping\n` | 5 | 8 | 3 empty boxes are left to fill |
| 3 | `buf.flip()` | 0 | 5 | The 5 bytes `ping\n` |
| 4 | `buf.get()` returns `p` | 1 | 5 | `ing\n` |
| 5 | Four more calls to `get()` | 5 | 5 | Nothing: `hasRemaining()` is false |

After step 2, the bytes from `position` to `limit` are boxes 5, 6, and 7: the **empty** tail. A `get` there would return garbage. After `flip` in step 3, the same window covers exactly the data.

![Before flip the readable window is empty because position is already at the end of the data. flip sets limit to that end and position to 0](../../web/public/figures/buffer-flip.svg)

The opposite direction has a method too. **`clear`** sets `position` to 0 and `limit` to `capacity`. It does not erase anything. It only makes the whole buffer available for the next fill.

### A write that sends only a part

On a non-blocking channel, `write` sends what fits now. `position` remembers how far it got, so the same buffer can simply be written again later.

Here the server wants to send the five bytes of `pong\n`. `ByteBuffer.wrap` gives a buffer that is already in draining mode, so no `flip` is needed.

| Step | Action | `position` | `limit` | Still to send |
| --- | --- | --- | --- | --- |
| 1 | `ByteBuffer.wrap("pong\n".getBytes())` | 0 | 5 | `pong\n` |
| 2 | `channel.write(buf)` sends 3 bytes | 3 | 5 | `g\n` |
| 3 | `buf.hasRemaining()` is true: keep the buffer | 3 | 5 | `g\n` |
| 4 | Later, `channel.write(buf)` sends 2 bytes | 5 | 5 | Nothing |

Nobody had to remember "3 bytes were sent". The buffer remembers. This is exactly how the reactor sends replies.

:::problem id=worked-flip title="Flipping a buffer" source="materials/sessions/ps-10.pptx" kind=worked solution_origin=source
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

### Recap: ByteBuffer

- A buffer has `capacity` (fixed), `position` (the next box), and `limit` (where to stop).
- Filling (`read`, `put`) and draining (`get`, `write`) both move `position` forward.
- **`flip`** after filling: `limit` goes to `position`, and `position` goes to 0.
- **`clear`** before filling again: `position` goes to 0, and `limit` goes to `capacity`.
- After a partial write, keep the buffer and write again. Do not flip it a second time.

## The reactor class

Now the code. The reactor is two classes. `Reactor` holds the selector and runs the communication thread. `NonBlockingConnectionHandler`, in the next section, holds everything that belongs to one client. This section walks through the four methods of `Reactor`.

### The main loop: serve

`serve` is the loop of the communication thread. In the bank picture, this is the receptionist's whole day: sleep by the board, and when the bell rings, deal with every lamp that is on. Look first at the setup, and then at the three lines inside the `for`.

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

The first four lines open the server's channel, make it non-blocking, and register it with the selector for one event: `OP_ACCEPT`.

Then comes the loop. `select()` is the **only** place where the communication thread blocks, and it blocks for all the channels together. When it returns, `selectedKeys()` holds the keys that have a ready event. A key that became invalid (its client is gone) is skipped. A key with an accept event can only be the server's channel, so it goes to `handleAccept`. Every other key belongs to a client, and goes to `handleReadWrite`. At the end the set of selected keys is cleared, so the next `select` starts fresh.

### A new client: handleAccept

When a client connects, three things happen, one per line pair. Look for the third argument of `register`.

```java
SocketChannel client = serverSock.accept();
client.configureBlocking(false);
NonBlockingConnectionHandler handler = new NonBlockingConnectionHandler(
    readerFactory.get(), protocolFactory.get(), client, this);
client.register(selector, SelectionKey.OP_READ, handler);
```

The client's channel is accepted and made non-blocking. A handler is built for it, with a fresh encoder-decoder and a fresh protocol from the factories, exactly as in the base server. Then the channel is registered for `OP_READ`, with **the handler as the attachment**. From now on, every event on this channel comes with this handler.

Notice what is not here: `OP_WRITE`. A new client is watched only for reading, because the server has nothing to send yet.

### An event on a client: handleReadWrite

This method is short because the real work is inside the handler. It takes the handler from the key, and asks it to continue reading or writing.

```java
NonBlockingConnectionHandler handler = (NonBlockingConnectionHandler) key.attachment();
if (key.isReadable()) {
    Runnable task = handler.continueRead();
    if (task != null) pool.submit(task);
}
if (key.isWritable())
    handler.continueWrite();
```

On a read event, `continueRead` reads the bytes that arrived and returns a **task**: a `Runnable` that will decode and process those bytes. The communication thread does not run the task. It submits it to the pool and moves on. On a write event, `continueWrite` sends replies that are waiting.

This is the division of work in six lines. The communication thread touches the channel. The workers touch the messages.

### Changing the interest set: updateInterestOps

The fourth method changes which events the selector watches for one client. The handler will use it to turn `OP_WRITE` on and off.

```java
void updateInterestOps(SocketChannel chan, int ops) {
    chan.keyFor(selector).interestOps(ops);
    selector.wakeup();
}
```

`keyFor` finds the channel's key, and `interestOps(ops)` replaces its interest set. `wakeup()` makes the communication thread return from `select` if it is sleeping there, so the new interest set is used immediately. This is the first, simple version of the method. The section on the selector thread shows a problem in it and the final version.

### Recap: the reactor class

- `serve` is the communication thread's loop: `select`, then handle every selected key.
- `handleAccept` registers a new client for `OP_READ`, and attaches its handler to the key.
- `handleReadWrite` calls `continueRead`, and submits the task it returns to the pool, or calls `continueWrite`.
- `updateInterestOps` replaces a client's interest set.
- The communication thread blocks in one place only: `select()`.

## The non-blocking connection handler

Each client has one `NonBlockingConnectionHandler`. It holds the client's channel, its encoder-decoder, its protocol, and one new thing: a **write queue**, a queue of `ByteBuffer`s with replies that are waiting to be sent.

Why a queue? In the blocking handler, the thread that computed a reply wrote it to the socket itself. Here a worker computes the reply, but only the communication thread may write to the channel, and only when the channel has room. So the worker **leaves the reply in the queue**, like a clerk who puts an answer in the customer's tray at the front desk, for the receptionist to hand over.

The handler has three pieces of code. Two run on the communication thread, and one runs on a worker.

| Piece | Runs on | What it does |
| --- | --- | --- |
| `continueRead` | The communication thread | Reads bytes from the channel, and returns a task |
| The task | A worker | Decodes, processes, and puts replies in the write queue |
| `continueWrite` | The communication thread | Writes replies from the queue to the channel |

### Reading: continueRead

`continueRead` is called on a read event. Look at how little it does: it reads the bytes and stops.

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

It allocates a buffer and reads into it whatever has arrived. A result of -1 means the client closed the connection, so the handler closes too and returns no task. Otherwise the buffer was filled, so it is flipped, ready to be drained. The return value is a small `Runnable` that remembers the buffer and will call `process(buf)` when a worker runs it.

`continueRead` does not decode and does not call the protocol. Decoding and processing can take time, and the communication thread has other clients to serve.

### Processing: the task of a worker

The task is the loop of the old blocking handler, with two differences. The bytes come from the buffer instead of the socket, and the reply goes to the write queue instead of the socket. Look at the two lines that handle the reply.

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

The worker drains the buffer byte by byte into the decoder. Each complete message goes to the protocol. A reply is encoded, wrapped in a `ByteBuffer`, and added to the write queue. Then the worker asks the reactor to watch this channel for `OP_WRITE` as well, because now there is something to send.

One buffer may hold several messages, or half a message. The loop handles both: it processes every message that completes, and an unfinished one stays in the decoder for the next task.

### Writing: continueWrite

`continueWrite` is called on a write event, which means "the channel has room". It sends as much as the channel accepts. Look at the `return` in the middle, and at the last line.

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

The loop looks at the first buffer in the queue, without removing it, and writes it. If part of the buffer is left, the channel is full. The method returns, the buffer **stays at the head of the queue** with its `position` in the middle, and the next write event continues from there. That is the partial write you traced in the `ByteBuffer` section. If the whole buffer was sent, it is removed, and the loop goes on to the next one.

When the queue is empty, there are two cases. If the protocol said the conversation is over, the handler closes the connection. Otherwise the interest set goes back to `OP_READ` only: there is nothing more to send, so the selector should stop reporting write events.

How much does one write event send? At least one byte, because the event only promises room for one byte, so possibly just a part of one reply. At most, all the replies in the queue, when the channel has room for all of them.

### When to watch for writing

The two events are treated in opposite ways.

**Read** usually stays on for the whole connection: the server always wants to know that a client sent something. Turning it off is a way to handle overload, for example when the output queues are full. The requests then pile up in the operating system, and TCP slows the sender down.

**Write** is on only while there is something to send. A worker turns it on after it adds a reply, and `continueWrite` turns it off when the queue is empty. The reason is that a channel is ready for writing almost all the time, unlike reading, which is ready only when the client sent something.

:::trap
Leaving `OP_WRITE` set when there is nothing to send makes `select` spin.

- **Why:** a channel is almost always ready for writing, so `select` returns immediately, finds nothing to do, and loops again, burning a whole CPU core.
- **The fix:** set `OP_WRITE` only while the write queue holds bytes, and clear it as soon as the last of them has been written.
:::

In the bank picture: a lamp that means "this customer can take an answer" is on almost always. If the receptionist watched those lamps while holding no answers, the bell would never stop ringing.

### One message, step by step

Now put everything together and follow **one message** through the whole reactor. A client is already connected and registered for `OP_READ`. Its protocol answers `ping` with `pong`, and messages are lines. The client sends the five bytes `ping\n`.

| Step | Where | Thread | What happens | Write queue | Interest set |
| --- | --- | --- | --- | --- | --- |
| 1 | `serve` | Communication | Sleeps in `select()` | empty | READ |
| 2 | The client | | Sends `ping\n` | empty | READ |
| 3 | `serve` | Communication | `select()` returns. The client's key is selected, and it is readable | empty | READ |
| 4 | `handleReadWrite` | Communication | Takes the handler from the key's attachment, calls `continueRead` | empty | READ |
| 5 | `continueRead` | Communication | Reads 5 bytes into a buffer (`position` 5), flips it (`position` 0, `limit` 5), returns a task | empty | READ |
| 6 | `handleReadWrite` | Communication | Submits the task to the pool, and goes back to `select()` | empty | READ |
| 7 | The task | Worker | Feeds `p`, `i`, `n`, `g` to the decoder: four times `null` | empty | READ |
| 8 | The task | Worker | Feeds `\n`: the decoder returns `"ping"` | empty | READ |
| 9 | The task | Worker | `protocol.process("ping")` returns `"pong"` | empty | READ |
| 10 | The task | Worker | Encodes the reply and adds the buffer `pong\n` to the write queue | `pong\n` | READ |
| 11 | The task | Worker | Calls `updateInterestOps` with READ and WRITE. The task ends | `pong\n` | READ, WRITE |
| 12 | `serve` | Communication | `select()` returns: the channel has room, so the key is writable | `pong\n` | READ, WRITE |
| 13 | `continueWrite` | Communication | Writes the buffer. All 5 bytes fit, so it is removed from the queue | empty | READ, WRITE |
| 14 | `continueWrite` | Communication | The queue is empty: `updateInterestOps` with READ only | empty | READ |
| 15 | `serve` | Communication | Sleeps in `select()` again | empty | READ |

Read the table once more and look only at the Thread column. The communication thread appears in every step that touches the channel or the selector: `select`, `read`, `write`. The worker appears in every step that touches the message: decode, process, encode. They meet in exactly two places: the **write queue** (steps 10 and 13) and the **interest set** (steps 11 and 14). Remember these two places. The section on synchronization is about them.

Two variations show why the code is written the way it is.

**The bytes arrive in two parts.** Suppose `pi` arrives first and `ng\n` later. Steps 3 to 7 happen for `pi`: the worker feeds two bytes to the decoder, gets `null` twice, and the task ends with no reply. Later the same steps happen for `ng\n`, in a new task, and this time the decoder completes `"ping"`. The half message waited inside the client's decoder between the two tasks.

**The channel is nearly full.** Suppose that in step 13 only 3 bytes fit. `continueWrite` returns in the middle, the buffer stays in the queue with `position` 3, and the interest set stays READ and WRITE. The next write event sends `g\n`, and only then does step 14 happen.

### Common mistakes, and what a reactor does not solve

Besides a forgotten `OP_WRITE`, three mistakes are common in a reactor:

- **Reading with no limit,** which fills the buffers and the queues.
- **A heavy or blocking loop on the communication thread,** which stalls every client, because that thread is the only one that does I/O.
- **Changing `interestOps` from a thread that is not the communication thread.** A later section explains why.

It is also worth knowing what a reactor does **not** do:

- **It does not make computations faster,** and it does not replace the thread pool. The messages are still processed by workers.
- **It does not promise fairness.** A "noisy" connection that sends all the time can take over, unless it is limited.
- **It does not fix logical problems,** such as a deadlock.

### Recap: the connection handler

- `continueRead` (communication thread) only reads bytes, flips the buffer, and returns a task.
- The task (worker) decodes, calls the protocol, adds each reply to the **write queue**, and asks for `OP_WRITE`.
- `continueWrite` (communication thread) writes from the queue. A buffer that was sent only in part stays at the head of the queue.
- `OP_READ` stays on. `OP_WRITE` is on only while the write queue holds bytes. Otherwise `select` spins.
- The two threads meet at the write queue and at the interest set.

## Synchronization in the reactor

The reactor is a concurrent program: one communication thread and several workers run at the same time. As in [Synchronization](topic:synchronization), the way to find the dangers is to look for data that two threads touch. There are two such places for each client.

| Shared data | Who touches it |
| --- | --- |
| The client's write queue and interest set | The communication thread and a worker |
| The client's encoder-decoder and protocol | Two workers, if two tasks of the same client run together |

### The communication thread and a worker

Each client's `writeQueue` is filled by workers and emptied by the communication thread, possibly at the same moment. So it must be a thread-safe queue:

```java
private final Queue<ByteBuffer> writeQueue = new ConcurrentLinkedQueue<>();
```

A thread-safe queue makes each single call safe. It does not make a **check followed by an action** safe. Look at the end of `continueWrite`, written here as its two steps:

```java
if (writeQueue.isEmpty())                     // the check
    reactor.updateInterestOps(chan, OP_READ); // the action: stop watching OP_WRITE
```

Suppose a worker finishes a second reply for the same client exactly between the check and the action.

| Step | Communication thread (`continueWrite`) | Worker (the task) | Write queue | Interest set |
| --- | --- | --- | --- | --- |
| 1 | Sends the last reply. Checks: the queue is empty | | empty | READ, WRITE |
| 2 | | Adds a new reply | 1 reply | READ, WRITE |
| 3 | | Sets READ and WRITE | 1 reply | READ, WRITE |
| 4 | Sets READ only | | 1 reply | READ |

At the end a reply sits in the queue, and the selector no longer watches the channel for writing. Nobody will send it. The client may be waiting for exactly that reply before it sends anything else, so no read event comes either, and the reply is stuck forever.

This is the "check, then act" bug again. We leave it open for a moment: the final version of `updateInterestOps`, two sections below, closes it.

### Two workers on the same client

The second danger is bigger. Suppose a client sends the two messages `AB;` and `CD;` (a message ends with `;`). The bytes arrive in two reads: first `AB;C`, and then `D;`. Each read produces a task, and the pool may run the two tasks **at the same time**, on two workers.

Both tasks feed bytes into the client's one decoder, which is not thread-safe.

| Step | Worker 1 (task 1: `AB;C`) | Worker 2 (task 2: `D;`) | The decoder holds |
| --- | --- | --- | --- |
| 1 | Feeds `A` | | A |
| 2 | | Feeds `D` | A D |
| 3 | Feeds `B` | | A D B |
| 4 | | Feeds `;` | Returns the message `ADB` |

The server now processes a message that the client never sent. And this is the gentle case: two threads inside one unsynchronized object can also corrupt it.

### Attempt 1: lock the handler

The first idea is the one from the synchronization chapter. Let a task lock the handler while it works, so that two tasks of one client never run together.

```java
return () -> {
    synchronized (this) { process(buf); }
};
```

The bytes no longer mix. But a lock promises only "one at a time". It says nothing about **which one first**. The tasks entered the pool in the right order, yet the worker that holds the second task may be scheduled first and take the lock first.

| Step | Worker 1 (task 1: `AB;C`) | Worker 2 (task 2: `D;`) | The decoder returns |
| --- | --- | --- | --- |
| 1 | Not scheduled yet | Takes the lock. Feeds `D`, `;` | The message `D` |
| 2 | Takes the lock. Feeds `A`, `B`, `;` | | The message `AB` |
| 3 | Feeds `C`. The task ends | | Nothing: `C` waits in the decoder |

The client sent `AB` and `CD`. The server executed `D` and `AB`, and a lonely `C` is left in the decoder to spoil the next message. Mutual exclusion is not enough. The reactor must keep **order**.

### Attempt 2: a queue of tasks for each client

To keep order, give every client its own queue of tasks. The communication thread adds each new task to the client's queue. What goes into the pool is a small job that says: "lock this handler, and run the **oldest** task in its queue."

Now it does not matter which worker runs first. Whoever gets the lock runs the oldest task, so the order is kept.

The problem moved to utilization. If one client sends many messages quickly, several workers pick up its jobs. One of them holds the lock, and all the others **wait on that lock**, doing nothing, while tasks of other clients wait in the pool's queue. In the bank: four clerks stand in line at one customer's tray, and the trays of the other customers are not touched.

The lesson of the two attempts: two tasks of the same client should never be in the pool together in the first place.

### Recap: the two races

- The write queue is shared by the communication thread and the workers, so it is a `ConcurrentLinkedQueue`.
- Checking that the queue is empty and then turning `OP_WRITE` off is a check-then-act race: a reply can be left behind.
- Two tasks of one client on two workers mix bytes in the client's decoder.
- A lock on the handler stops the mixing, but does not keep the order of the tasks.
- A queue for each client keeps the order, but workers pile up on one client's lock.

## The actor thread pool

The third attempt is the one the reactor uses. It is a thread pool with one extra promise: **the tasks of one client run one at a time, in the order they were submitted, and no worker ever waits for them.**

### One tray for each customer

In the back room of the bank, every customer has a tray, and forms are added to a tray in the order they arrive. The rule for the clerks: **a tray is worked on by at most one clerk at a time.** A clerk never stands and waits for a tray that someone else is using. She takes a form from a tray that nobody is working on. And a clerk who finishes a form looks in the same tray, and if another form is there, it is the next to be done.

The pool calls each client an **actor**, and keeps two pieces of data:

- **`acts`:** a map from each actor to the queue of its pending tasks. This is the tray.
- **`playingNow`:** the set of actors that have a task in the thread pool right now. These are the trays that a clerk is working on.

In the reactor the actor is the client's connection handler, so the reactor's submit line becomes:

```java
pool.submit(handler, task);
```

The first argument says whose task it is. That is the information an ordinary pool did not have.

### Three short methods

**`submit`** is called by the communication thread. Look at the two branches: a task goes to the real threads only if its actor is idle.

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

If the actor is not playing, it is marked as playing and the task is executed. If the actor already has a task in the pool, the new task only joins the actor's pending queue. It is **not** given to any thread, so no thread waits for it.

**`execute`** sends a task to the real thread pool, `threads`. Look at the `finally`: the task is wrapped, so that something happens when it ends.

```java
private void execute(Runnable task, T act) {
    threads.submit(() -> {
        try { task.run(); }
        finally { complete(act); }
    });
}
```

The worker runs the task, and then, even if the task threw an exception, calls `complete` for this actor.

**`complete`** is called by the worker that has just finished a task. It decides what happens to the actor next.

```java
private void complete(T act) {
    synchronized (act) {
        Queue<Runnable> pending = pendingRunnablesOf(act);
        if (pending.isEmpty()) playingNow.remove(act);
        else execute(pending.poll(), act);
    }
}
```

If the actor has no pending task, it is removed from `playingNow`: it is idle again. Otherwise the oldest pending task is taken out and executed, and the actor stays in `playingNow`.

### Three tasks, traced

Client X sends quickly, and the communication thread submits three tasks for it: R1, R2, R3. Client Y sends once: S1. The pool has several threads.

| Step | Event | `playingNow` | Pending of X | In the thread pool |
| --- | --- | --- | --- | --- |
| 1 | `submit(X, R1)`: X is idle | X | empty | R1 |
| 2 | `submit(X, R2)`: X is playing | X | R2 | R1 |
| 3 | `submit(Y, S1)`: Y is idle | X, Y | R2 | R1, S1 |
| 4 | `submit(X, R3)`: X is playing | X, Y | R2, R3 | R1, S1 |
| 5 | R1 ends. `complete(X)`: a task is pending | X, Y | R3 | R2, S1 |
| 6 | S1 ends. `complete(Y)`: nothing is pending | X | R3 | R2 |
| 7 | R2 ends. `complete(X)`: a task is pending | X | empty | R3 |
| 8 | R3 ends. `complete(X)`: nothing is pending | nobody | empty | nothing |

Look at the last column. X never has two tasks there at once, so its decoder and protocol are never used by two threads. R2 enters only after R1 ended, and R3 only after R2, so the order is kept. And in step 3, Y's task went straight to a free thread, even though X had work waiting: X occupies one thread at most, and the other threads stay free for other clients.

Compare with the two failed attempts. No worker ever blocks on a client's lock (the problem of attempt 2), and the order does not depend on the scheduler (the problem of attempt 1).

### Synchronization inside the pool

The pool itself is shared between threads, so it needs protection too.

**`submit` and `complete` lock the actor.** `submit` runs on the communication thread, and `complete` runs on a worker. Both read and change the state of the same actor: is it playing, and what is pending. Without the lock, this could happen: `complete` sees an empty queue, then `submit` sees that the actor is still playing and adds a task to the queue, then `complete` removes the actor from `playingNow`. The task would sit in the queue with nobody to run it. The lock on `act` makes each of the two methods one atomic step. Notice that the lock is held only for these few lines, never while a task runs.

**The collections are thread-safe.** `acts` is reached by many threads, so it must be a thread-safe map, and `playingNow` is a concurrent set, created with `ConcurrentHashMap.newKeySet()`.

### Forgetting a client that left

One detail is about memory. When a client disconnects, the selector drops its key, and with the key goes the last ordinary reference to the handler. The garbage collector should now free the handler. But `acts` still holds the handler as a key of the map, so it would never be freed, and the map would grow with every client that ever connected.

The fix is a `WeakHashMap`: a map that drops an entry once nothing else refers to its key.

`WeakHashMap` is not thread-safe, so every access to it goes through a `ReadWriteLock`, the reader-writer lock from [Synchronizers and liveness](topic:liveness):

- **The read lock** can be held by many threads at once, as long as no thread holds the write lock. It is for operations that do not change the data, here `get`.
- **The write lock** is held by one thread only, and blocks all readers and writers. It is for changes, here `put`.

Why this lock, and not `synchronized`? A `put` changes the structure of the map, so a `get` that runs at the same moment may return a wrong value. They must exclude each other. But `get` is called all the time and `put` rarely, only for a new client. With `synchronized`, readers would block each other for no reason. With a reader-writer lock, any number of `get` calls run together.

The method that finds an actor's queue shows both locks. Look for which lock surrounds `get` and which surrounds `put`.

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

The method reads the actor's queue under the read lock. Only when the actor has no queue yet, which happens once for each client, it takes the write lock and adds one.

The lecture notes also show a version of the actor pool that uses CAS instead of `synchronized`. It is extra reading, and this lesson does not use it.

### Recap: the actor thread pool

- An actor is a client's handler. Each actor has a queue of pending tasks (`acts`), and the busy actors are in `playingNow`.
- `submit` runs a task only if its actor is idle. Otherwise the task waits in the actor's queue, not on a thread.
- `execute` wraps the task, and `complete` starts the actor's next task or marks the actor idle.
- Result: one client's tasks run one at a time, in order, and other threads stay free.
- `submit` and `complete` lock the actor. `acts` is a `WeakHashMap` behind a `ReadWriteLock`, so a client that left can be freed.

## Only one thread touches the selector

One problem is still open from the synchronization section, and the simple `updateInterestOps` hides another one. Both have the same cure.

### A worker can get stuck

In Java, changing a channel's registration can **block** the thread that makes the change, while another thread is inside `select` on the same selector.

Now look at who calls `updateInterestOps`. A worker calls it after it adds a reply to the write queue. And where is the communication thread at that moment? Most of the time it is sleeping inside `select`. So a worker, whose whole purpose was never to block, may get stuck. In the bank: a clerk walks to the front and tries to change a lamp on the board while the receptionist is asleep, leaning on it.

### Leaving a task for the communication thread

The rule that fixes it: **only the communication thread touches the selector.** Any other thread that wants a change does not make it. It leaves a **task** that describes the change, and wakes the communication thread up.

You already know this idea. It is how a worker "writes" to a channel: it leaves the reply in the write queue. Here the worker leaves a small `Runnable` in a second queue, `selectorTasks`.

The `Reactor` class needs two new fields for this:

```java
private Thread selectorThread;
private final Queue<Runnable> selectorTasks = new ConcurrentLinkedQueue<>();
```

- **`selectorThread`** remembers which thread is the communication thread. The first line of `serve` sets it: `selectorThread = Thread.currentThread();`. The thread that runs `serve` is the communication thread, so it stores itself.
- **`selectorTasks`** holds the changes that other threads asked for. Workers add to it and the communication thread removes from it, so it must be thread-safe, like the write queue. Each client has its own write queue, but there is only **one** `selectorTasks` for the whole reactor.

Now `updateInterestOps` can ask "am I the communication thread?" by comparing `Thread.currentThread()` with `selectorThread`. Look at the two branches of the final version.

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

If the caller **is** the communication thread (for example from `continueWrite`), nobody is inside `select`, so it makes the change directly. Any other thread adds a task to `selectorTasks`, and calls `wakeup()`, which makes `select` return. The task checks that the key is still valid, because the client may have disconnected in the meantime.

The communication thread runs the waiting tasks every time it returns from `select`. Its loop gets two new lines:

```java
selector.select();
while (!selectorTasks.isEmpty())
    selectorTasks.remove().run();
```

So the full order of one round is: wake up, run the selector tasks, and then handle the selected keys.

### The write race, closed

This change also closes the race at the end of `continueWrite`, the one where a reply was left behind. Recall the bad order: the communication thread saw an empty queue, a worker added a reply and asked for READ and WRITE, and then the communication thread set READ only. The last change won, and it was the wrong one.

Run the same schedule with the final version.

| Step | Communication thread (`continueWrite`) | Worker (the task) | Interest set | `selectorTasks` |
| --- | --- | --- | --- | --- |
| 1 | Checks: the write queue is empty | | READ, WRITE | empty |
| 2 | | Adds a reply to the write queue | READ, WRITE | empty |
| 3 | | Calls `updateInterestOps`: leaves a task "set READ and WRITE", calls `wakeup` | READ, WRITE | 1 task |
| 4 | Sets READ only, directly | | READ | 1 task |
| 5 | Returns to `select`, which returns at once because of the `wakeup` | | READ | 1 task |
| 6 | Runs the task: sets READ and WRITE | | READ, WRITE | empty |

The worker's change is no longer made at the moment the worker asks for it. It waits in `selectorTasks`, and the communication thread runs it only **after** it finished `continueWrite`. So the worker's change is always the last one, the final interest set is READ and WRITE, and the reply is sent on the next write event.

What if the worker added its reply just **before** the check in step 1? Then `continueWrite` sees the reply and sends it. Later the worker's task turns `OP_WRITE` on for an empty queue, which costs one extra write event: `continueWrite` runs, finds nothing, and turns it off again. That is harmless.

### Reusing buffers

A last, small improvement. `continueRead` allocates a new `ByteBuffer` for every read, and the buffer becomes garbage as soon as the task ends. The full reactor keeps a shared pool of buffers instead, in a `ConcurrentLinkedQueue`, with two methods:

- **`leaseBuffer()`** takes a buffer from the pool and calls `clear` on it, or allocates a new one when the pool is empty. `continueRead` calls it instead of allocating.
- **`releaseBuffer(buf)`** returns the buffer to the pool. The worker's task calls it in a `finally`, after it used all the bytes.

This is where `clear` from the `ByteBuffer` section is used: a returned buffer has its markers wherever the last task left them, and `clear` makes it ready to be filled again. The queue is a concurrent one because the communication thread takes buffers and workers return them.

The next section shows the full reactor, with the buffer pool in it.

### Recap: the selector thread

- A change to a registration can block while another thread is in `select`, so workers must not make it.
- A thread that is not the communication thread adds a task to `selectorTasks` and calls `wakeup()`.
- The communication thread runs those tasks each time `select` returns.
- A worker's request for `OP_WRITE` therefore always takes effect after the current `continueWrite`, so no reply is left behind.
- Read buffers are leased from a shared pool and released by the task.

## The full reactor code

Every piece you met in this chapter, put together. This is the reactor that the course's exams print in their appendix, with the method names used here. **Learn to find your way in it,** because an exam question asks you to change it, not to write it from memory.

| Class | Its job | Explained in |
| --- | --- | --- |
| `Reactor` | The selector and the main loop | The reactor class |
| `NonBlockingConnectionHandler` | Reads, processes, and writes for one client | The non-blocking connection handler |
| `ActorThreadPool` | Runs each client's tasks in order | The actor thread pool |

### Reactor.java

Look for the two places that use `selectorThread`, and for the line after `select()` that runs the waiting tasks.

```java
import java.io.IOException;
import java.net.InetSocketAddress;
import java.nio.channels.*;
import java.util.Queue;
import java.util.concurrent.ConcurrentLinkedQueue;
import java.util.function.Supplier;

public class Reactor<T> {
    private final int port;
    private final Supplier<MessagingProtocol<T>> protocolFactory;
    private final Supplier<MessageEncoderDecoder<T>> readerFactory;
    private final ActorThreadPool<NonBlockingConnectionHandler<T>> pool;
    private Selector selector;

    private Thread selectorThread;            // the communication thread
    private final Queue<Runnable> selectorTasks = new ConcurrentLinkedQueue<>();

    public Reactor(int numThreads, int port,
                   Supplier<MessagingProtocol<T>> protocolFactory,
                   Supplier<MessageEncoderDecoder<T>> readerFactory) {
        this.pool = new ActorThreadPool<>(numThreads);
        this.port = port;
        this.protocolFactory = protocolFactory;
        this.readerFactory = readerFactory;
    }

    public void serve() {
        selectorThread = Thread.currentThread();
        try (Selector selector = Selector.open();
             ServerSocketChannel serverSock = ServerSocketChannel.open()) {

            this.selector = selector;         // so that the other methods can use it

            serverSock.bind(new InetSocketAddress(port));
            serverSock.configureBlocking(false);
            serverSock.register(selector, SelectionKey.OP_ACCEPT);

            while (!Thread.currentThread().isInterrupted()) {
                selector.select();            // the only place this thread blocks
                runSelectionThreadTasks();

                for (SelectionKey key : selector.selectedKeys()) {
                    if (!key.isValid()) continue;
                    if (key.isAcceptable()) handleAccept(serverSock);
                    else handleReadWrite(key);
                }
                selector.selectedKeys().clear();
            }
        } catch (ClosedSelectorException ex) {
            // close() was called: the server was asked to stop
        } catch (IOException ex) {
            ex.printStackTrace();
        }
        pool.shutdown();
    }

    private void handleAccept(ServerSocketChannel serverSock) throws IOException {
        SocketChannel client = serverSock.accept();
        client.configureBlocking(false);
        NonBlockingConnectionHandler<T> handler = new NonBlockingConnectionHandler<>(
                readerFactory.get(), protocolFactory.get(), client, this);
        client.register(selector, SelectionKey.OP_READ, handler);
    }

    private void handleReadWrite(SelectionKey key) {
        @SuppressWarnings("unchecked")
        NonBlockingConnectionHandler<T> handler =
                (NonBlockingConnectionHandler<T>) key.attachment();

        if (key.isReadable()) {
            Runnable task = handler.continueRead();
            if (task != null) pool.submit(handler, task);
            else if (!key.isValid()) return;  // the client disconnected
        }
        if (key.isWritable()) handler.continueWrite();
    }

    void updateInterestOps(SocketChannel chan, int ops) {
        SelectionKey key = chan.keyFor(selector);
        if (key == null) return;              // the client is already gone
        if (Thread.currentThread() == selectorThread) {
            key.interestOps(ops);
        } else {
            selectorTasks.add(() -> { if (key.isValid()) key.interestOps(ops); });
            selector.wakeup();
        }
    }

    private void runSelectionThreadTasks() {
        while (!selectorTasks.isEmpty())
            selectorTasks.remove().run();
    }

    public void close() throws IOException {
        selector.close();
    }
}
```

### NonBlockingConnectionHandler.java

Look at which thread runs each part. `continueRead` and `continueWrite` run on the communication thread. The lambda that `continueRead` returns runs on a worker.

```java
import java.io.IOException;
import java.nio.ByteBuffer;
import java.nio.channels.SelectionKey;
import java.nio.channels.SocketChannel;
import java.util.Queue;
import java.util.concurrent.ConcurrentLinkedQueue;

public class NonBlockingConnectionHandler<T> {
    private static final int BUFFER_SIZE = 1 << 13;    // 8K
    private static final Queue<ByteBuffer> BUFFER_POOL = new ConcurrentLinkedQueue<>();

    private final MessageEncoderDecoder<T> encdec;
    private final MessagingProtocol<T> protocol;
    private final SocketChannel chan;
    private final Reactor<T> reactor;
    private final Queue<ByteBuffer> writeQueue = new ConcurrentLinkedQueue<>();

    public NonBlockingConnectionHandler(MessageEncoderDecoder<T> encdec,
                                        MessagingProtocol<T> protocol,
                                        SocketChannel chan, Reactor<T> reactor) {
        this.encdec = encdec;
        this.protocol = protocol;
        this.chan = chan;
        this.reactor = reactor;
    }

    public Runnable continueRead() {
        ByteBuffer buf = leaseBuffer();
        boolean success = false;
        try {
            success = chan.read(buf) != -1;            // -1: the client disconnected
        } catch (IOException ex) {
            ex.printStackTrace();
        }

        if (!success) {
            releaseBuffer(buf);
            close();
            return null;
        }
        buf.flip();
        return () -> {                                 // the worker's job
            try {
                process(buf);
            } finally {
                releaseBuffer(buf);
            }
        };
    }

    private void process(ByteBuffer buf) {
        while (buf.hasRemaining()) {
            T msg = encdec.decodeNextByte(buf.get());
            if (msg != null) {
                T reply = protocol.process(msg);
                if (reply != null) {
                    writeQueue.add(ByteBuffer.wrap(encdec.encode(reply)));
                    reactor.updateInterestOps(chan, SelectionKey.OP_READ | SelectionKey.OP_WRITE);
                }
            }
        }
    }

    public void continueWrite() {
        while (!writeQueue.isEmpty()) {
            try {
                ByteBuffer top = writeQueue.peek();
                chan.write(top);
                if (top.hasRemaining()) return;        // the channel is full; try later
                writeQueue.remove();
            } catch (IOException ex) {
                ex.printStackTrace();
                close();
                return;                                // nobody left to write to
            }
        }
        if (protocol.shouldTerminate()) close();
        else reactor.updateInterestOps(chan, SelectionKey.OP_READ);
    }

    public void close() {
        try {
            chan.close();
        } catch (IOException ex) {
            ex.printStackTrace();
        }
    }

    private static ByteBuffer leaseBuffer() {
        ByteBuffer buf = BUFFER_POOL.poll();
        if (buf == null) return ByteBuffer.allocateDirect(BUFFER_SIZE);
        buf.clear();
        return buf;
    }

    private static void releaseBuffer(ByteBuffer buf) {
        BUFFER_POOL.add(buf);
    }
}
```

### ActorThreadPool.java

The reactor creates one pool, and the actor `T` is a client's handler. Look at `submit` and `complete`: both lock the actor, and neither holds the lock while a task runs.

```java
import java.util.*;
import java.util.concurrent.*;
import java.util.concurrent.locks.ReadWriteLock;
import java.util.concurrent.locks.ReentrantReadWriteLock;

public class ActorThreadPool<T> {
    private final Map<T, Queue<Runnable>> acts = new WeakHashMap<>();
    private final ReadWriteLock actsRWLock = new ReentrantReadWriteLock();
    private final Set<T> playingNow = ConcurrentHashMap.newKeySet();
    private final ExecutorService threads;

    public ActorThreadPool(int numThreads) {
        threads = Executors.newFixedThreadPool(numThreads);
    }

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

    private void execute(Runnable task, T act) {
        threads.submit(() -> {
            try { task.run(); }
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

    public void shutdown() {
        threads.shutdownNow();
    }
}
```

### A protocol and a main, to run it

The three classes above never mention what a message is. To get a server, give them a protocol and an encoder-decoder. This one sends every line back, and ends the conversation after `bye`.

```java
import java.nio.charset.StandardCharsets;
import java.util.Arrays;

interface MessageEncoderDecoder<T> {
    byte[] encode(T message);
    T decodeNextByte(byte nextByte);          // a message when one is complete, else null
}

interface MessagingProtocol<T> {
    T process(T msg);                         // the reply, or null for none
    boolean shouldTerminate();
}

class LineMessageEncoderDecoder implements MessageEncoderDecoder<String> {
    private byte[] bytes = new byte[1 << 10];
    private int len = 0;

    public byte[] encode(String message) {
        return (message + "\n").getBytes(StandardCharsets.UTF_8);
    }

    public String decodeNextByte(byte nextByte) {
        if (nextByte == '\n') {
            String line = new String(bytes, 0, len, StandardCharsets.UTF_8);
            len = 0;
            return line;
        }
        if (len == bytes.length) bytes = Arrays.copyOf(bytes, len * 2);
        bytes[len++] = nextByte;
        return null;
    }
}

class EchoProtocol implements MessagingProtocol<String> {
    private boolean shouldTerminate = false;

    public String process(String msg) {
        shouldTerminate = msg.equals("bye");
        return msg;
    }

    public boolean shouldTerminate() { return shouldTerminate; }
}

public class Main {
    public static void main(String[] args) {
        new Reactor<>(3, 7777,                // 3 workers, port 7777
                () -> new EchoProtocol(),
                () -> new LineMessageEncoderDecoder()).serve();
    }
}
```

Put the four files in one folder, then compile and run them with `javac *.java` and `java Main`. From another terminal, `nc localhost 7777` connects as a client: every line you type comes back.

### Differences from the exam appendix

The appendix is the same design. Expect these small differences:

- **Names:** `updateInterestOps` is called `updateInterestedOps` there, and `acts` is called `actors`.
- **Interfaces:** there, `Reactor` implements `Server` and the handler implements `ConnectionHandler`.
- **Two lines added here,** both for a client that disconnects at a bad moment:
  - `if (key == null) return;` in `updateInterestOps`. A worker may finish a reply after the client's key was removed, and then `keyFor` returns `null`. Without this line, that one client stops the whole server with a `NullPointerException`.
  - `return;` after `close()` in `continueWrite`. Without it, the loop tries to write to the closed channel again and again.

## The rules the reactor follows

The whole design rests on four rules. Whenever someone changes a reactor, for example to add a counter, a log, or a second selector, these are the rules to check the change against.

### Rule 1: a clear division of work

**Only the communication thread reads from channels, writes to them, and changes the selector. Decoding, the protocol, and encoding run in tasks on the pool.**

A change breaks this rule from either side. If the communication thread runs something slow or blocking (the protocol, a write to a file, a `sleep`), every client stalls, because no other thread does I/O. If a worker reads or writes a channel itself, the order of the bytes and the registration of events are no longer under one thread's control.

### Rule 2: other threads leave work in a queue

**Another thread never does the communication thread's job directly. It leaves the work in a queue, and the communication thread does it.**

You saw the rule twice. A worker that has a reply adds it to `writeQueue`. A worker that wants a different interest set adds a task to `selectorTasks`. A new feature follows the same shape. For example, to send a message to a client from some other thread, add it to that client's write queue and ask for `OP_WRITE`. Do not call `chan.write`.

### Rule 3: first the reply, then the request for OP_WRITE

**Add the reply to `writeQueue` first, and only then ask for `OP_WRITE`.**

Consider the opposite order. The worker asks for `OP_WRITE` first. The communication thread may get a write event immediately, run `continueWrite`, find an **empty** queue, and turn `OP_WRITE` off again. Only then does the worker add the reply, and it sits in the queue with nobody watching. With the right order, whenever a write event fires, the reply is already there.

### Rule 4: count where the thing really happens

When a reactor has to measure something, the place of the counting matters.

- **Bytes written** are counted when `chan.write` returns, by the number it returns. A reply that was added to the write queue has not been written yet, and a non-blocking write may send only a part of a buffer.
- **Bytes read** are counted right after `chan.read`, by the number it returns.
- **A message is handled** when `protocol.process` returned, not when the decoder found it and not when its task was submitted.

### Recap: the four rules

- The communication thread does the I/O and owns the selector. Workers do the thinking.
- Other threads hand work to the communication thread through `writeQueue` and `selectorTasks`.
- A reply enters the write queue **before** `OP_WRITE` is requested.
- Bytes are counted by what `read` and `write` return. A message is counted after `process` returned.

## What we learned

**A general server.** A server is a protocol plus a concurrency model, and both are parameters. The protocol is two interfaces: `MessageEncoderDecoder` for encoding and framing, and `MessagingProtocol` for the meaning of messages. Every client gets its own pair, made by factories.

**Four models.** A single thread serves one client at a time. A thread per client serves everyone, and collapses with thousands of clients. A thread pool bounds the threads, but ties each thread to one client's whole conversation. The reactor gives a pool thread one **message**, and gives all the I/O to one communication thread.

**The reactor's tools.** Non-blocking channels never wait. A selector wakes the communication thread when a channel is ready to accept, read, or write. A `ByteBuffer` carries the bytes, with `flip` between filling and draining.

**One message's path.** `select` returns, `handleReadWrite` calls `continueRead`, the bytes go to a task on the pool, the task decodes and calls the protocol, the reply goes to the write queue, `OP_WRITE` is turned on, and `continueWrite` sends the reply and turns `OP_WRITE` off.

**Synchronization.** The write queue is a concurrent queue. The actor thread pool runs the tasks of one client one at a time and in order, without making any worker wait. Only the communication thread touches the selector, and other threads leave it tasks.

| I need to... | Use |
| --- | --- |
| Find where a message ends in a stream of bytes | `MessageEncoderDecoder.decodeNextByte` |
| Decide what a message means and what to reply | `MessagingProtocol.process` |
| Give every client its own decoder and protocol | Factories (`Supplier`) |
| Serve a few clients with short conversations | A single thread, or a thread per client |
| Serve thousands of connections with few threads | The reactor |
| Wait for an event on any of many channels | `selector.select()` |
| Know which client an event belongs to | The key's attachment: the handler |
| Switch a buffer from filling to draining | `flip()` |
| Reuse a buffer for a new read | `clear()` |
| Send a reply from a worker | Add it to `writeQueue`, then ask for `OP_WRITE` |
| Stop `select` from spinning | Turn `OP_WRITE` off when the write queue is empty |
| Keep one client's messages in order | The actor thread pool |
| Change the selector from another thread | A task in `selectorTasks`, and `wakeup()` |

- **Next:** [The command-invocation server](topic:serialization) uses the same reactor with a protocol whose messages are Java objects.

## Practice

:::problem id=prac-reactor-encdec title="A length-prefixed chat message" source="materials/lectures/lecture-11-reactor.pptx" kind=exercise solution_origin=derived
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

    public byte[] encode(String message) { ... }        // the length byte, then the text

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
- [x] The rule for what `/leave` does belongs in the protocol.
- [ ] It returns a message right after reading the length.
- [ ] Half a message from one read is lost.

- **The encoder-decoder handles framing.** The protocol handles meaning, such as what a `/leave` message does.
- **Nothing is lost between reads,** because the decoder keeps the unfinished message in its fields.
:::

:::

:::problem id=prac-reactor-factories title="One protocol object per quiz client" source="materials/lectures/lecture-11-reactor.pptx" kind=exercise solution_origin=derived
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
- **So each client needs its own decoder.** A factory that creates a new one on every `get()` gives exactly that.
:::

:::

:::problem id=ps10-stomp title="STOMP frames" source="materials/sessions/ps-10.pptx" kind=exercise solution_origin=derived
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

:::check id=ps10-stomp-q3
The server reads a client's frames from a TCP stream, byte by byte.

It knows that a whole frame has arrived when it reads {{=the null character|a blank line|the second newline}}.

The blank line inside a frame marks {{=the end of the headers|the end of the frame|the start of the next frame}}.

If one read from the socket brings a frame and a half, the half {{=is kept until its null character arrives|is thrown away|is processed as a short frame}}.

- **Framing:** every STOMP frame ends with `'\0'`. That is how the receiver finds message boundaries in a stream of bytes.
- **The blank line** only separates the headers from the body.
- **TCP does not keep message boundaries,** so the decoder must keep the bytes of an unfinished frame until the rest arrives.
:::
:::

:::problem id=prac-reactor-models title="Choosing a concurrency model" source="materials/lectures/lecture-11-reactor.pptx" kind=exercise solution_origin=derived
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
:::

:::problem id=prac-reactor-events title="Events on a weather server" source="materials/notes/lecture-notes.pdf" kind=exercise solution_origin=derived
A weather server is built as a reactor. One communication thread waits on a selector, and handles the channels that have an event.

| Event | Value | Reported when |
| --- | --- | --- |
| `OP_READ` | 1 | At least one byte has arrived from the client |
| `OP_WRITE` | 4 | The channel has room for at least one outgoing byte |
| `OP_ACCEPT` | 16 | A new client is connecting |

- **The interest set** of a channel is the set of events the selector watches for it. It is one number: the values of the watched events, joined with `|`.
- **Testing a flag:** `ops & OP_WRITE` is not 0 exactly when the write flag is on in `ops`.

```java
class WeatherHandler { ... }     // one for each client: its decoder, its protocol, its replies

// when a client connects
SocketChannel client = serverSock.accept();
client.configureBlocking(false);
WeatherHandler handler = new WeatherHandler();
client.register(selector, SelectionKey.OP_READ, handler);    // line R

// when the selector reports an event on a client's key
WeatherHandler h = (WeatherHandler) key.attachment();        // line A
```

:::check id=prac-reactor-events-q1
Right after line R, the selector watches this client for {{=reading only|reading and writing|accepting}}.

Later the client's interest set is changed to the number 5. Now the selector watches it for {{=reading and writing|writing only|accepting and reading}}.

With `ops = 5`, the value of `ops & OP_WRITE` is {{=4|0|5}}.

- **Line R** registers the channel with `OP_READ` only. A new client has nothing waiting to be sent.
- **5 is 1 + 4,** which is `OP_READ | OP_WRITE`.
- **`5 & 4` is 4,** which is not 0, so the write flag is on.
:::

:::check id=prac-reactor-events-q2
3,000 clients are connected. The selector reports that one key is readable. How does the communication thread find the `WeatherHandler` of that client in line A?

- [ ] It searches a list of all the handlers for the one with this channel.
- [x] The handler was attached to the key in line R, and the key hands it back.
- [ ] It creates a new handler for every event.
- [ ] It asks the client to send its name first.

- **The third argument of `register`** is the attachment: an object that stays with the key.
- **Every event on this channel** comes with the same key, so the thread gets the same handler, with the half messages and the waiting replies of this client.
:::
:::

:::problem id=ps10-flip title="A partial write after flip" source="materials/sessions/ps-10.pptx" kind=exercise solution_origin=derived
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
- **A second `flip` is a bug:** it would set `limit` to 3 and `position` to 0, so the server would send `PON` again and never send the `G`.
:::
:::

:::problem id=prac-buffer-trace title="One buffer, one read" source="materials/notes/lecture-notes.pdf" kind=exercise solution_origin=derived
A server reads a client's request into a buffer, and then takes the bytes out one by one. The client sent the six bytes of `TEMP?` and a newline.

```java
ByteBuffer buf = ByteBuffer.allocate(10);
int n = channel.read(buf);       // line 2: n == 6
buf.flip();                      // line 3
byte first = buf.get();          // line 4
// ... five more calls to buf.get() ...
buf.clear();                     // line 6
```

- **A `ByteBuffer` has three indexes:** `position`, `limit`, and `capacity`. The bytes in play are the ones from `position` up to `limit`.
- **`channel.read`** stores bytes at `position` and moves `position` past them. **`get`** returns the byte at `position` and moves `position` one step.
- **`flip`** sets `limit` to the current `position`, and then `position` to 0.
- **`clear`** sets `position` to 0 and `limit` to `capacity`. It erases nothing.

:::check id=prac-buffer-trace-q1
Right after line 2, `position` is {{=6|0|10}} and `limit` is {{=10|6|0}}.

Right after line 3, `position` is {{=0|6|10}} and `limit` is {{=6|10|0}}.

Right after line 6, `limit` is {{=10|6|0}}.

- **The read** stored six bytes in boxes 0 to 5, so `position` is 6. The limit is still the capacity.
- **`flip`** closes the window around the data: from 0 to 6.
- **`clear`** opens the whole buffer for the next read: from 0 to 10.
:::

:::check id=prac-buffer-trace-q2
A programmer deletes line 3. What does `buf.get()` in line 4 return?

- [ ] The byte `T`, because it is the first byte in the buffer.
- [x] The byte in box 6, which the read never filled.
- [ ] The newline, because it was stored last.
- [ ] Nothing: the call blocks until more bytes arrive.

- **Without `flip`, `position` is still 6,** right after the data. `get` takes the byte there, from the empty tail.
- **Filling and draining use the same index.** That is why a buffer is flipped between them.
:::
:::

:::problem id=prac-reactor-walk title="A word travels through a dictionary server" source="materials/notes/lecture-notes.pdf" kind=exercise solution_origin=derived
A dictionary server is built as a reactor. A message is a line. The protocol answers `DEFINE cat` with one line that explains the word.

- **The communication thread** is the only thread that waits on the selector and touches the channels.
- **The workers** are the threads of a pool. They run tasks.

```java
class Reactor {
    void serve() {                       // communication thread
        // loop: selector.select(), then for each ready key:
        //   readable: Runnable task = handler.continueRead();  pool.submit(handler, task);
        //   writable: handler.continueWrite();
    }
}

class DictionaryHandler {                // one for each client
    // its fields: the client's channel, a line decoder, a protocol, and writeQueue

    Runnable continueRead() { ... }      // chan.read(buf), buf.flip(), then returns the task:
                                         //   for each byte: decoder.decodeNextByte(b)
                                         //   for each whole message: protocol.process(msg),
                                         //   add the encoded reply to writeQueue, ask for OP_WRITE

    void continueWrite() { ... }         // chan.write from writeQueue. When the queue is empty:
}                                        //   back to OP_READ only
```

:::check id=prac-reactor-walk-q1
A client sends `DEFINE cat` and a newline, and all the bytes arrive together.

The bytes are read from the channel by {{=the communication thread|a worker}}.

`protocol.process` is called by {{=a worker|the communication thread}}.

The worker, when it has the reply, {{=adds it to the write queue|writes it to the channel|returns it to the communication thread}}.

The reply reaches the client when {{=the communication thread runs continueWrite|the worker's task ends|the client sends its next message}}.

- **`continueRead`** runs on the communication thread, but it only reads bytes. The task it returns runs on a worker.
- **A worker never writes to a channel.** It leaves the reply in the write queue and asks the selector to watch for writing.
- **On the write event,** the communication thread sends what is in the queue.
:::

:::check id=prac-reactor-walk-q2
Another time, the bytes arrive in two reads: first `DEFI`, and a second later `NE cat` and a newline. What does the task of the first read do?

- [ ] It waits on the worker until the rest of the message arrives.
- [ ] It processes `DEFI` as a short message.
- [x] It feeds four bytes to the decoder, gets no message, and ends.
- [ ] It puts the four bytes back into the channel.

- **The decoder keeps `DEFI` in its fields** and returns `null` four times. No message, so no reply.
- **The task ends at once,** and the worker is free for other clients.
- **The task of the second read** feeds the rest to the same decoder, which then returns the whole message.
:::
:::

:::problem id=ps11-write-interest title="Watching for write" source="materials/sessions/ps-11.pptx" kind=exercise solution_origin=derived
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
            if (top.hasRemaining()) return;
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

:::check id=ps11-write-interest-q3
When should the selector watch a channel for writing?

- [ ] For the whole life of the connection.
- [x] Only while unsent bytes wait in the write queue.
- [ ] Only while the client is sending.
- [ ] Never, because a direct write always sends everything.

- **Turn it on** when a reply is queued, and **off** once the last byte was written.
- **A non-blocking write may send only a part,** so someone must say when there is room for the rest.
:::

:::

:::problem id=prac-write-order title="The reply first, or the flag first" source="materials/notes/lecture-notes.pdf" kind=exercise solution_origin=derived
A ticket server is built as a reactor. A worker thread computes a reply and calls `send`. The selector thread runs `continueWrite` whenever the selector reports a write event for the channel.

```java
class TicketHandler {
    private final Queue<ByteBuffer> writeQueue = new ConcurrentLinkedQueue<>();
    private SocketChannel chan;          // non-blocking
    private SelectionKey key;            // this channel's registration with the selector

    void send(ByteBuffer reply) {                 // worker thread
        key.interestOps(SelectionKey.OP_READ | SelectionKey.OP_WRITE);   // line 1
        writeQueue.add(reply);                                           // line 2
    }

    void continueWrite() throws IOException {     // selector thread, on a write event
        while (!writeQueue.isEmpty()) {
            ByteBuffer top = writeQueue.peek();
            chan.write(top);
            if (top.hasRemaining()) return;
            writeQueue.remove();
        }
        key.interestOps(SelectionKey.OP_READ);    // nothing left to send
    }
}
```

- **`OP_WRITE`** is reported when the channel has room for at least one outgoing byte, which is true almost all the time.
- The write queue is empty, and the channel is watched for `OP_READ` only. A worker now calls `send`.

:::check id=prac-write-order-q1
The worker runs line 1, and the scheduler stops it before line 2. The selector thread reports a write event at once and runs `continueWrite`. Then the worker runs line 2. What is the result?

- [ ] The reply is sent twice.
- [x] The reply is in the queue, but the channel is watched for reading only.
- [ ] The selector thread spins forever.
- [ ] The reply is sent on the next write event.

- **`continueWrite` found an empty queue,** so it skipped the loop and turned `OP_WRITE` off.
- **Line 2 came too late.** No write event will be reported for this channel, so nobody sends the reply.
:::

:::check id=prac-write-order-q2
The fix is to swap the two lines of `send`.

With the fixed order, whenever a write event is reported because of this `send`, the queue {{=already holds the reply|may still be empty|holds the reply twice}}.

The rule is: first {{=add the reply to the write queue|ask for OP_WRITE|write to the channel}}, and only then {{=ask for OP_WRITE|add the reply to the write queue|close the key}}.

- **The reply is added before anyone is told to look for it.** A write event that comes after the request always finds it.
- **The worker never calls `chan.write` itself.** Writing to the channel is the selector thread's job.
:::
:::

:::problem id=ps11-actor-order title="Two messages from one bidder" source="materials/sessions/ps-11.pptx" kind=exercise solution_origin=derived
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
:::

:::problem id=exam-19a-q3 title="What an actor pool promises" source="materials/exams/exam-2019-a.pdf" kind=exam solution_origin=derived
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

:::

:::problem id=prac-actor-trace title="Two players in an actor pool" source="materials/notes/lecture-notes.pdf" kind=exercise solution_origin=derived
A game server gives its tasks to an `ActorThreadPool`. Each player's connection handler is an actor. `threads` is an ordinary pool with 4 threads.

```java
public class ActorThreadPool<T> {
    // acts:       a map from each actor to the queue of its pending tasks
    // playingNow: the set of actors that have a task in 'threads' now
    private final ExecutorService threads;

    public void submit(T act, Runnable r) {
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

Two players are connected: Dana, with handler `hD`, and Omer, with handler `hO`. Nothing is running. Then three calls are made, in this order, and no task has finished yet:

```java
pool.submit(hD, d1);
pool.submit(hO, o1);
pool.submit(hD, d2);
```

:::check id=prac-actor-trace-q1
After the three calls, `playingNow` holds {{=both handlers|only Dana's handler|no handler}}.

The tasks that were handed to `threads` are {{=d1 and o1|d1, o1 and d2|only d1}}.

The task `d2` is {{=in the pending queue of Dana's handler|running on a third thread|in the pending queue of Omer's handler}}.

- **`d1` and `o1`** each found an idle actor, so the actor was marked as playing and the task was executed.
- **`d2`** found Dana's handler in `playingNow`, so it only joined her pending queue. Two threads of `threads` are still free, but `d2` does not use them.
:::

:::check id=prac-actor-trace-q2
Now `d1` ends, and later `d2` ends. Omer's task is still running.

When `d1` ends, `complete` {{=hands d2 to the threads|removes Dana's handler from playingNow|waits for o1 to end}}.

At that moment Dana's handler {{=stays in playingNow|leaves playingNow}}.

When `d2` ends, Dana's handler {{=is removed from playingNow|stays in playingNow|is removed from the server}}.

- **After `d1`:** the pending queue holds `d2`, so `complete` takes it out and executes it. The actor never stopped being busy.
- **After `d2`:** the pending queue is empty, so the actor becomes idle. Dana's next task will be executed at once.
- **Omer's task plays no part.** Each actor is handled on its own.
:::
:::

:::problem id=prac-actor-weakmap title="A map that forgets players who left" source="materials/notes/lecture-notes.pdf" kind=exercise solution_origin=derived
An actor thread pool keeps, for every connected client, a queue of that client's waiting tasks. The key of the map is the client's connection handler.

```java
public class ActorThreadPool<T> {
    private final Map<T, Queue<Runnable>> acts = new WeakHashMap<>();
    private final ReadWriteLock actsRWLock = new ReentrantReadWriteLock();

    private Queue<Runnable> pendingRunnablesOf(T act) {
        actsRWLock.readLock().lock();
        Queue<Runnable> pending = acts.get(act);
        actsRWLock.readLock().unlock();
        if (pending == null) {                        // the first task of this actor
            actsRWLock.writeLock().lock();
            acts.put(act, pending = new LinkedList<>());
            actsRWLock.writeLock().unlock();
        }
        return pending;
    }
}
```

- **A `WeakHashMap`** drops an entry once nothing outside the map refers to its key. It is not thread-safe.
- **A read lock** can be held by many threads together, as long as nobody holds the write lock. **A write lock** is held by one thread, and keeps all the others out.
- Many threads call `pendingRunnablesOf` all the time.

:::check id=prac-actor-weakmap-q1
A client disconnects, and the server drops every other reference to its handler. Why is `acts` a `WeakHashMap` and not an ordinary map?

- [ ] An ordinary map is slower when there are many clients.
- [x] An ordinary map would keep the handler forever, so its memory is never freed.
- [ ] A `WeakHashMap` is thread-safe, and an ordinary map is not.
- [ ] A `WeakHashMap` keeps the tasks in order.

- **An ordinary map holds a normal reference to its keys.** The handler of every client that ever connected would stay in memory.
- **A `WeakHashMap` lets the garbage collector free the handler,** and then drops its entry.
- **It is not thread-safe.** That is why the locks are there.
:::

:::check id=prac-actor-weakmap-q2
`get` runs under {{=the read lock|the write lock|no lock}}, and `put` runs under {{=the write lock|the read lock|no lock}}.

Two threads that call `get` at the same moment {{=both proceed|wait for each other}}.

A thread that calls `get` while another thread is inside `put` {{=waits until the put is done|proceeds and may read a wrong value}}.

- **`get` does not change the map,** so many readers can run together. It is called all the time, so this matters.
- **`put` changes the map's structure,** so it must be alone. It happens rarely, once for each new client.
:::
:::

:::problem id=exam-19b-q3 title="The next request on the same worker" source="materials/exams/exam-2019-b.pdf" kind=exam solution_origin=derived
The reactor gives its tasks to an `ActorThreadPool`, with the client's connection handler as the actor. This is the pool's code:

```java
public class ActorThreadPool<T> {
    // playingNow: the set of actors that have a task in 'threads' now
    private final Map<T, Queue<Runnable>> acts = new WeakHashMap<>();   // pending tasks of each actor
    private final ExecutorService threads;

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

    private Queue<Runnable> pendingRunnablesOf(T act) { ... }   // the actor's queue in 'acts'
}
```

**A requested change:** when a request is done, the same thread goes on to the actor's next request, with no new `Runnable`. The thread runs a loop instead.

:::check id=exam-19b-q3-q1
How should the new loop work?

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

:::

:::problem id=prac-selector-tasks title="A request left for the selector thread" source="materials/notes/lecture-notes.pdf" kind=exercise solution_origin=derived
In a reactor, one thread, the selector thread, sleeps inside `selector.select()` until a channel has an event. Worker threads process messages, and sometimes need the selector to watch a channel for writing as well.

- **A fact about Java:** changing a key's interest set can block the calling thread while another thread is inside `select` on the same selector.

```java
class Reactor {
    private Selector selector;
    private Thread selectorThread;
    private final Queue<Runnable> selectorTasks = new ConcurrentLinkedQueue<>();

    void updateInterestOps(SocketChannel chan, int ops) {
        SelectionKey key = chan.keyFor(selector);
        if (Thread.currentThread() == selectorThread) {
            key.interestOps(ops);
        } else {
            selectorTasks.add(() -> { if (key.isValid()) key.interestOps(ops); });
            selector.wakeup();           // makes select() return
        }
    }

    void serve() {                       // the selector thread's loop
        while (true) {
            selector.select();
            while (!selectorTasks.isEmpty())
                selectorTasks.remove().run();
            // ... then handle the keys that have an event ...
        }
    }
}
```

:::check id=prac-selector-tasks-q1
A simpler version of `updateInterestOps` has one line, `chan.keyFor(selector).interestOps(ops)`, whoever the caller is. What can go wrong when a worker calls it?

- [ ] The selector thread wakes up too often.
- [x] The worker may block, because the selector thread is inside `select`.
- [ ] The key becomes invalid.
- [ ] Nothing, as long as the write queue is thread-safe.

- **The selector thread spends most of its time inside `select`.** A worker that changes a registration at that moment may get stuck.
- **A reactor's workers should never block** on anything that has to do with I/O.
:::

:::check id=prac-selector-tasks-q2
A worker calls the `updateInterestOps` of the listing.

The worker {{=adds a task to selectorTasks|changes the interest set itself|waits for the selector thread}}, and then {{=calls wakeup|calls select|returns the key}}.

The interest set is really changed by {{=the selector thread|the worker|a new thread}}, {{=right after select returns|the next time the client sends|when the worker's task ends}}.

- **Only the selector thread touches the selector.** Other threads describe the change in a small `Runnable` and leave it in a queue.
- **`wakeup`** matters: without it the selector thread could sleep for a long time before it runs the task.
- **The task checks `key.isValid()`,** because the client may have disconnected in the meantime.
:::
:::

:::problem id=exam-17a-q3 title="Where framing runs" source="materials/exams/exam-2017-a.pdf" kind=exam solution_origin=derived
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

**Two methods are also added to the reactor,** to measure it:

- **`ioThroughput()`** returns `(byteRead + byteWritten) / time`.
- **`compThroughput()`** returns `processedMessages / (time * threadPoolSize)`.
- **`time`** is the time since the server started, in milliseconds.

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

:::

:::problem id=exam-16b-q3 title="Executor fairness" source="materials/exams/exam-2016-b.pdf" kind=exam solution_origin=derived
A student says two things about this reactor:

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

:::check id=exam-16b-q3-q3
Now fix it, so that the executor serves first the client that used the server less.

The executor's queue should be {{=a priority queue|a first-in, first-out queue|a stack}}.

The task with the highest priority belongs to the client with {{=the fewest handled requests|the most handled requests|the oldest connection}}.

To count bytes sent, `write` adds {{=the number of bytes actually written|the size of the whole buffer|the number of waiting replies}}.

- **The priority comes from the tasks' `compareTo`,** which compares bytes or handled requests.
- **A non-blocking write may send only a part,** so only the returned count is right.
- **Each task counts for its own client,** so the order reflects each client's share.
:::

:::

:::problem id=exam-18a-q3 title="A saturated selector" source="materials/exams/exam-2018-a.pdf" kind=exam solution_origin=derived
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

:::check id=exam-18a-q3-q3
Now implement Nahum's proposal. A new client connects.

The listening server socket is registered with {{=only the first selector|both selectors|only the second selector}}.

The client goes to the selector that {{=has fewer registered channels|was used least recently|has no ready events}}.

The second reactor runs protocol tasks on {{=the same worker pool|a second pool of its own|its selector thread}}.

- **The number of keys registered with a selector** tells how many channels it serves.
- **The second reactor only serves clients handed to it.** On a tie the first selector keeps the client.
:::
:::

:::problem id=exam-20a-q3 title="A logger for the reactor" source="materials/exams/exam-2020-a.pdf" kind=exam solution_origin=derived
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

A shared `logger` is added to the reactor, and each action calls `logger.log` right where it happens:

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

:::check id=exam-20a-q3-q2
Which threads may become blocked because of the log, and why?

- [x] The selector thread, because it logs too.
- [x] A worker thread, because it logs too.
- [x] A thread waits while another holds the logger's lock.
- [x] Writing to the file is blocking I/O.
- [ ] Only workers, since the selector thread never blocks.

- **Two reasons:** the synchronized method, and the blocking file write.
- **A blocked selector thread is the worst case:** no client is served.
:::

:::check id=exam-20a-q3-q3
Suppose the file can be opened as a `FileChannel` that works like a socket channel: it can be non-blocking and registered with a selector. No thread may block because of the log.

In the new design, `log` only {{=adds the message to a thread-safe queue|writes the message to the file|waits until the file is ready}}.

The file's channel is watched for {{=writing|reading|accepting}}.

The queued messages are written by {{=the selector thread, when the file is ready|the worker that logged them|a new thread per message}}.

- **It is the same design as the write queue of a client:** others add, the selector thread writes.
- **A partial write stays in the queue** for the next event.
:::

:::

:::problem id=exam-24a-q3 title="Communication threads" source="materials/exams/exam-2024-a.pdf" kind=exam solution_origin=derived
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
class NonBlockingConnectionHandler {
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
- **Unfairness is not a new problem:** the original reactor does not promise fairness either.
:::

:::check id=exam-24a-q3-q2
One more problem involves a worker thread. A communication thread, which is not the selector thread, runs `continueWrite` and sends all the responses. Right after it sees that `writeQueue` is empty, a worker adds a new response, and leaves its task for the selector thread. Only then does the communication thread leave its own task.

The selector thread runs the two tasks in the order they were added: first the change to {{=both OP_READ and OP_WRITE|OP_READ only}}, and then the change to {{=OP_READ only|both OP_READ and OP_WRITE}}.

In the end the channel is registered for {{=OP_READ only, and the new response is not sent|OP_READ and OP_WRITE, and the response is sent|nothing, and the client is disconnected}}.

- **In the original reactor** `continueWrite` runs on the selector thread, which changes the registration at once. A worker's change is a task that runs later, so the final state is `OP_READ | OP_WRITE`.
- **Here both changes are tasks,** and the wrong one can be the last. The selector thread goes back to sleep in `select`, and the response waits in the queue.
:::
:::

:::problem id=exam-15a-q3 title="A reactor over UDP" source="materials/exams/exam-2015-a.pdf" kind=exam solution_origin=derived
A company runs an Echo server built as a reactor over TCP. These are the classes of this reactor, trimmed:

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
:::
