---
id: bridge-servers
title: "Review: protocols and servers"
kind: bridge
reviews: [networking, reactor, serialization]
blurb: "A look back at communication between processes: what TCP really delivers, how a server finds messages and gives them meaning, and what happens when two clients reach the same data."
sources:
  - "materials/notes/lecture-notes.docx.pdf"
---

The last three chapters built a server in layers: bytes on a connection, messages found in those bytes, a protocol that gives the messages meaning, and threads that serve many clients at once. This review walks through all the layers in a food-delivery service, with its couriers, menus, and orders. It closes the communication part of the course.

## What the connection delivers

- **TCP is a session, like a phone call.** It gives a reliable stream of bytes, in the order they were sent. See [Communication between processes](topic:networking).
- **A stream has no message boundaries.** One read returns whatever bytes have arrived so far: half a message, exactly one, or two glued together.
- **So a TCP application frames its messages,** with a delimiter such as a newline, or with a length prefix, in an encoding both sides agree on.
- **UDP is a datagram, like a letter.** There is no connection and no `accept`. A datagram arrives whole or not at all, and it may be lost or arrive out of order.

| | TCP | UDP |
| --- | --- | --- |
| Unit | A stream of bytes | Whole datagrams |
| Lost data | Sent again | Stays lost |
| Order | Kept | Not kept |
| Who finds the messages | The application | The transport layer |

:::problem id=br6-what-arrives title="Position reports from a courier" source="materials/notes/lecture-notes.docx.pdf" kind=exercise solution_origin=derived
- A courier's phone reports its position to the delivery server.
- The protocol: a report is a short text, and the byte `#` marks its end.
- The phone sends two reports, one right after the other: first `A1B2#`, then `C3D4#`.

:::check id=br6-what-arrives-q1
The phone sends both reports on one TCP connection. The server calls `read` on that connection with a large buffer. Which of these can the first `read` return?

- [ ] `C3D4#`
- [x] `A1B2#C3`
- [x] `A1`
- [ ] `C3D4#A1B2#`
- [x] `A1B2#C3D4#`
- [ ] `A1C3#`

- **The stream keeps the order and loses nothing,** so the first read starts at `A`, and no byte is skipped or moved.
- **The stream does not keep the boundaries.** A read can stop in the middle of a report, and it can run past the end of one report into the next.
:::

:::check id=br6-what-arrives-q2
Now the phone sends the two reports as two UDP datagrams, `A1B2#` and then `C3D4#`. Which of these can happen at the server?

- [x] It receives `C3D4#` first, and `A1B2#` after it.
- [ ] It receives one datagram that holds `A1B2#C3D4#`.
- [x] It receives `C3D4#`, and `A1B2#` never arrives.
- [ ] It receives a datagram that holds only `A1`.
- [x] It receives nothing at all.

- **UDP does not promise delivery or order.** Each datagram may be lost, and the two may arrive in either order.
- **A datagram that does arrive is whole.** It is never split, and never merged with another one.
:::

:::check id=br6-what-arrives-q3
The TCP server finds the reports with this decoder. The server passes it every byte it reads, one call per byte.

```java
class ReportDecoder {
    private String soFar = "";          // the unfinished report

    // a report when one is complete, else null
    public String decodeNextByte(byte nextByte) {
        if (nextByte != '#') {
            soFar = soFar + (char) nextByte;
            return null;
        }
        String report = soFar;
        soFar = "";
        return report;
    }
}
```

By mistake, the server creates one `ReportDecoder` and uses it for two couriers, each on its own connection. Courier X sends `A1B2#` and courier Y sends `C3D4#`. The server reads `A1` from X, then `C3` from Y, then `B2#` from X, then `D4#` from Y, and passes the bytes to the shared decoder in that order.

The first report the decoder returns is {{=A1C3B2|A1B2|C3D4}}.

Nobody sent that report. It happened because the field `soFar` holds {{=one unfinished report, and two connections added to it|a copy of every report that arrived|nothing between one call and the next}}.

The server needs {{=one decoder for each connection|one decoder for each report|one decoder for each worker thread}}.

- **The decoder has state:** the text of the report collected so far. That state belongs to one conversation.
- **Two connections that share it mix their bytes.** The second report it returns is `D4`, which is also wrong.
- **That is why a server gets a factory for decoders,** and calls it once for every client it accepts.
:::
:::

## The layers of the server

- **`MessageEncoderDecoder`** turns a message into bytes, and finds messages in a stream of bytes, one byte at a time: `decodeNextByte` returns a message when one is complete, and `null` otherwise. See [Server design and the reactor](topic:reactor).
- **`MessagingProtocol`** gives a message its meaning: `process` returns the reply, or `null` for none, and `shouldTerminate` says when the conversation is over.
- **The connection handler** ties one client to one decoder and one protocol. It feeds each byte to the decoder, passes each complete message to the protocol, and sends the encoded reply.
- **The concurrency model** decides which thread runs the handler: a single thread, a thread per client, a thread pool, or the reactor.
- **In the reactor,** one selector thread, also called the communication thread, does all the I/O without blocking, a `Selector` tells it which client is ready, and a task for a worker is one message, not a whole conversation.
- **A length prefix frames any content.** The first 4 bytes hold the length *n*, and the next *n* bytes are the message. See [The command-invocation server](topic:serialization).

```java
public interface MessageEncoderDecoder<T> {
    byte[] encode(T message);
    T decodeNextByte(byte nextByte);
}

public interface MessagingProtocol<T> {
    T process(T msg);
    boolean shouldTerminate();
}
```

:::problem id=br6-prefix-in-pieces title="A menu item in pieces" source="materials/notes/lecture-notes.docx.pdf" kind=exercise solution_origin=derived
- A restaurant's tablet sends its menu items to the delivery server over TCP, one message per item.
- Framing: 2 length bytes, most significant byte first, and then that many bytes of text. Every item has at least one character.
- The server passes every byte it reads to the decoder, one call per byte.

```java
class MenuItemDecoder {
    private int lengthBytesRead = 0;
    private int length = 0;
    private final ByteArrayOutputStream text = new ByteArrayOutputStream();

    // an item when one is complete, else null
    public String decodeNextByte(byte nextByte) {
        if (lengthBytesRead < 2) {                     // still reading the length
            length = (length << 8) | (nextByte & 0xff);
            lengthBytesRead++;
            return null;
        }
        text.write(nextByte);                          // reading the text
        if (text.size() < length)
            return null;
        String item = new String(text.toByteArray(), StandardCharsets.UTF_8);
        text.reset();
        length = 0;
        lengthBytesRead = 0;
        return item;
    }
}
```

Three reads bring these bytes. Length bytes are written as numbers, and bytes of text as letters.

```text
first read:    0 5 p i z
second read:   z a 0
third read:    3 t e a
```

:::check id=br6-prefix-in-pieces-q1
Follow `decodeNextByte` through the three reads.

During the first read, it returns an item {{=never|once|twice}}.

In the second read, it returns `pizza` {{=when the byte a arrives|when the byte 0 arrives|when the read ends}}.

At the end of the second read, the decoder is holding {{=one of the two length bytes of the next item|a complete length of 0|nothing at all}}.

In the third read, the byte `3` {{=completes the length, which is 3|is the first byte of the item's text|completes an item}}.

The second item is {{=tea|3tea|ea}}.

- **The decoder never sees reads.** It sees one byte at a time, and it keeps its place between calls in its fields.
- **That is why the splits do not matter.** `pizza` arrives in two reads, and the length of `tea` arrives as `0` in one read and `3` in the next. The decoder puts them together.
:::

:::check id=br6-prefix-in-pieces-q2
The server is a reactor: one selector thread, which runs the loop around the `Selector`, and a pool of worker threads. The protocol's `process` looks an item up in the menu and returns a reply for the tablet. Which thread does each job for this tablet's connection?

Reading the bytes from the tablet's channel into a buffer: {{=the selector thread|a worker thread|a new thread for this tablet}}.

Passing those bytes to `decodeNextByte`, and calling `process` on each item: {{=a worker thread, as one task|the selector thread|the tablet}}.

Writing the bytes of the reply to the channel: {{=the selector thread, once the channel is ready for writing|the worker, as soon as process returns|a new thread for this reply}}.

If one call of `process` takes ten seconds, the bytes of the other restaurants {{=are still read, because the selector thread is free|all wait ten seconds}}.

- **The reactor splits the work in two.** One thread does all the I/O and never blocks. The workers do the decoding and the processing, which may be slow, in memory only.
- **A worker does not write to the channel.** It puts the encoded reply in the connection's write queue, and the selector thread sends it.
- **If `process` ran on the selector thread,** nobody would do I/O for ten seconds, and every client would wait.
:::
:::

## Commands, and data that everyone shares

- **A command is an object that runs itself on the server's data.** The client sends the object. The protocol's `process` calls `execute(data)` and sends back the result.
- **The command and its result travel as bytes,** so both must be `Serializable`. A `static` field and a `transient` field are not written. A field whose class is not serializable makes the write fail.
- **Reading builds a new object** with the same field values. It is not the object the client had.
- **Each client has its own handler, decoder, and protocol object. The data is one object, shared by all of them.**
- **The actor thread pool keeps one client's tasks in order,** and never runs two of them at once. Tasks of different clients do run at the same time, on different workers.

```java
public interface Command<T> extends Serializable {
    Serializable execute(T data);
}
```

:::problem id=br6-what-travels title="What travels with an order" source="materials/notes/lecture-notes.docx.pdf" kind=exercise solution_origin=derived
- The delivery server holds one `OrderBook`. A customer's app sends it a `PlaceOrder` command over the network.
- The app turns the command into bytes with `writeObject`. The server builds the command back from the bytes with `readObject`.
- The server then calls `execute` on that command with its own `OrderBook`, and sends the returned value back to the app.
- Before it sends, the app runs `PlaceOrder.priority = 2;`. The server's code never assigns `priority`.

```java
public interface Command<T> extends Serializable {
    Serializable execute(T data);
}

class OrderBook {                        // lives on the server
    private final List<String> dishes = new ArrayList<>();
    public void add(String dish) { dishes.add(dish); }
    public int size() { return dishes.size(); }
}

class PlaceOrder implements Command<OrderBook> {
    static int priority = 0;
    private final String dish;
    private transient int typedAt;       // the hour, on the app's clock

    PlaceOrder(String dish, int typedAt) { this.dish = dish; this.typedAt = typedAt; }

    public Serializable execute(OrderBook book) {
        book.add(dish);
        return "ORDER " + book.size();
    }
}
```

:::check id=br6-what-travels-q1
The app runs `new PlaceOrder("soup", 13)` and sends the command. What does the server have after `readObject`?

The field `dish` of the server's command is {{="soup"|null}}.

Its field `typedAt` is {{=0|13}}.

On the server, `PlaceOrder.priority` is {{=0|2}}.

The `OrderBook` {{=never travels: it is the server's object, passed to execute|is sent along with the command|must be Serializable for this to work}}.

What travels back to the app is {{=one String|the whole OrderBook|nothing}}.

- **An ordinary field is written.** A `transient` field is skipped, and after the read it holds the default value of its type, which is 0 for an `int`.
- **A `static` field belongs to the class, not to the object,** so it is not written. The app's `priority` is 2, and the server's is still 0.
- **The data stays on the server.** Only the command and the result cross the network, so only they must be `Serializable`.
:::

:::check id=br6-what-travels-q2
Someone adds a field to `PlaceOrder`, of a new class:

```java
class Courier {                          // does not implement Serializable
    String name = "Dana";
}

// the new field in PlaceOrder:
private Courier preferred = new Courier();
```

What happens when the app sends a `PlaceOrder` now?

- [ ] The field is skipped without an error, and `preferred` is `null` on the server.
- [ ] The bytes are sent, and the server's `readObject` throws, because it cannot build a `Courier`.
- [x] The app's `writeObject` throws `NotSerializableException`, and the server never gets the command.
- [ ] The `Courier` object stays in the app, and the server's command refers to it over the network.

- **Everything reachable from a serializable object must itself be serializable,** or be marked `transient`.
- **The check is made when writing.** `writeObject` follows the field `preferred`, finds an object whose class is not `Serializable`, and throws.
- **Nothing is skipped silently.** Only `transient` and `static` fields are left out.
:::

:::check id=br6-what-travels-q3
`PlaceOrder` has a field `private Courier preferred = new Courier();`, and `Courier` is this class:

```java
class Courier {                          // does not implement Serializable
    String name = "Dana";
}
```

Sending the command fails in `writeObject`. Which changes, each by itself, let the command be sent?

- [x] Declare the field as `private transient Courier preferred`.
- [ ] Declare the field as `private final Courier preferred`.
- [x] Declare the class as `class Courier implements Serializable`.
- [ ] Move `Courier` inside `PlaceOrder`, as a nested class.

- **`transient`:** the field is skipped, so the write succeeds. The server's command has `preferred == null`.
- **A serializable `Courier`:** the courier is written along with the command, and the server gets a copy of it. Its only field is a `String`, which is serializable.
- **`final` and nesting change nothing here.** The field is still written, and its class still does not implement `Serializable`.
:::
:::

:::problem id=br6-two-clients-one-counter title="Two customers, one free courier" source="materials/notes/lecture-notes.docx.pdf" kind=exercise solution_origin=derived
- The delivery server is a reactor. Its workers are an actor thread pool: the pool keeps a separate queue of tasks for each connection.
- The server holds one `CourierPool`, with 1 free courier.
- Customers A and B, on two connections, each send one `AssignCourier` command at the same moment.
- For each command, a worker calls `execute` with the server's `CourierPool`, and sends the returned string back to that customer.

```java
public interface Command<T> extends Serializable {
    Serializable execute(T data);
}

class CourierPool {
    private int free;

    CourierPool(int couriers) { free = couriers; }

    // invariant: free() >= 0
    public synchronized int free() { return free; }
    public synchronized void take() { free--; }
}

class AssignCourier implements Command<CourierPool> {
    public Serializable execute(CourierPool pool) {
        if (pool.free() > 0) {
            pool.take();
            return "ASSIGNED";
        }
        return "BUSY";
    }
}
```

:::check id=br6-two-clients-one-counter-q1
What does the actor thread pool promise about these two commands?

- [ ] They run one after the other, because the pool runs one task at a time.
- [ ] A's command runs first if A's bytes were read first.
- [x] Nothing: they belong to different connections, so two workers may run them at the same time.
- [ ] Both run on the selector thread, in the order they arrived.

- **The pool orders the tasks of one connection,** and never runs two of them at once.
- **Its whole purpose is to let different connections be served at once.** So two workers can be inside `execute`, on the same `CourierPool`, together.
:::

:::check id=br6-two-clients-one-counter-q2
Follow a run in which two workers are inside `execute` at the same time.

Both workers can pass the `if`, because {{=the lock of the pool is free between free() and take()|free() is not synchronized|each worker has its own CourierPool}}.

In that run, the two replies are {{=ASSIGNED and ASSIGNED|ASSIGNED and BUSY|BUSY and BUSY}}, and `free` ends at {{=-1|0|1}}.

That state {{=breaks the invariant of CourierPool: one courier was given to two customers|is a legal state of CourierPool}}.

- **Each method of `CourierPool` is one step.** `execute` makes two calls, and the other worker's `free()` can run between them.
- **Both checks saw 1 free courier.** Then 1 - 1 - 1 = -1. With one courier, one customer should get `ASSIGNED` and the other `BUSY`.
:::

:::check id=br6-two-clients-one-counter-q3
Which changes make the check and the take one step, so that `free` never goes below 0?

One of the options uses this new method of `CourierPool`:

```java
public synchronized boolean tryTake() {
    if (free == 0) return false;
    free--;
    return true;
}
```

- [ ] `execute` is declared `public synchronized Serializable execute(CourierPool pool)`.
- [x] In `execute`, the whole `if` statement is wrapped in `synchronized (pool) { ... }`.
- [ ] The field `free` is declared `volatile`.
- [x] `execute` becomes `return pool.tryTake() ? "ASSIGNED" : "BUSY";`.
- [ ] The actor thread pool is replaced by an ordinary thread pool with the same number of workers.

- **`synchronized (pool)` uses the lock that the pool's own methods use.** No other worker can enter `free()` or `take()` between this worker's check and its take.
- **`tryTake` does the same from the inside:** the check and the take sit in one synchronized method.
- **A `synchronized execute` locks the command object.** Each customer sent a command of its own, so the two workers take two different locks.
- **`volatile` does not join a check and an action into one step.**
- **An ordinary pool promises even less** than the actor pool, and it also lets two workers run at once.
:::
:::
