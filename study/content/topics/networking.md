---
id: networking
title: Communication between processes
blurb: "Why processes communicate, network layers, sockets and ports, and UDP versus TCP."
sources:
  - "materials/notes/lecture-notes.docx.pdf"
  - "materials/lectures/Chapter 10 - Networking.pptx"
  - "materials/sessions/PS9 2026.pptx"
---

So far the course dealt with concurrency of several threads inside one process. This chapter moves to processes that talk to each other, usually on different computers.

- **Why processes communicate:** the scenarios that need it, and the client-server architecture that this part of the course uses.
- **The network:** its layers, and the concepts of host, IP address, socket, and port.
- **The two kinds of connection:** UDP and TCP, and a print server written with each.
- **Encoding:** how text becomes bytes, and why both sides must name the same charset.
- **Other mechanisms:** a short map of the other ways processes communicate.

## Why processes communicate

So far the course dealt with a concurrency model of several threads in one process:

- **one memory space** for all the threads (a shared heap),
- **a stack of its own** for each thread,
- **autonomy over the processor** (even when the processor is shared by several threads, the values in the registers are specific to each thread).

It turns out that this concurrency model, in which several tasks run concurrently in one process, is not enough for common applications that need concurrency.

- **Isolation:** one process cannot reach the memory of another process, and the two may run on different computers and different systems. So they must exchange messages.

For example:

1. **Several processes on the same computer that need to cooperate,** and in particular to "talk" to each other (less common).
   - **An application for building a timetable** (a real case):
     - the scheduling engine (an implementation of the algorithm that solves all the constraints) is a process in the logic language Prolog,
     - the user interface is implemented in Java,
     - so ongoing communication is needed between the two processes.
   - **An application for managing a newsroom:**
     - the application is in C++, and includes a word processor,
     - the spell check is done by a separate process (because of the complexity of a spell check in Hebrew), `ispell` or `aspell`.
2. **Two processes running on different computers.**
   - **The client-server architecture:**

```text
Web Client  -- GET www.cs.bgu.ac.il/~spl212/a.html\n -->  Web Server
Web Client  <-------------- a.html -------------------  Web Server

Price Client -- GET-PRICE iphone4.1; -->  Price Server
Price Client <-- [<store17, 1500>, <store48, 1600>]; --  Price Server

```

   - **The peer-to-peer architecture,** in which every process talks directly to several others, with no central server.
3. **A cluster of computers in the cloud** that run a "big data" job together (cloud computing), or a complex algorithm that needs more concurrency than the number of threads possible in one process.

This part of the course focuses on the client-server architecture, the most common one. In particular, it goes through the different communication problems for its design, up to defining a general, efficient server pattern.

## The architecture of the network

Communication between different computers on such a network relies on different levels of communication and services, or, if you like, an architecture of several "layers".

To explain this, look at what happens when you send a letter to a friend.

| Sender | Post office | Receiver |
| --- | --- | --- |
| Write the letter, put it in an envelope, mark the sender and receiver addresses, drop the envelope in the mailbox | Collect letters from the mailboxes, move them to the local post office, sort them by address, move them between post offices along a route that fits the addresses, check that no part was lost on the way | Take the letter out of the mailbox, read it, answer it |

A computer network works the same way, in layers. Each layer has a defined job and a defined protocol, gives a service to the layer above it, and hides how it does it.

| Layer | What it does | Unit of data |
| --- | --- | --- |
| **Application** | The layer we write in: applications, programs that rely on communication with other processes. Communication with other processes goes through an interface given by the transport layer (a service of the run-time environment), with operations to receive or read and to write or send | Message |
| **Transport** | The abstraction of a direct connection between processes for the application layer. It is responsible for moving the information that arrives at the router to the right place in the local process, and in the other direction, for moving information sent by a process on the computer to the network layer. It also provides extra services (examples later). The existing implementations are the TCP and UDP protocols | Segment / datagram (דטגרם) |
| **Network** (also: internet) | Moving units of information across the network, along a route of "routers" from one remote node to another (implementing routing algorithms). It also defines the network addresses (IP) | Packet |
| **Data link** (also: link, network access) | Moving bits from one node to its neighbor. Error detection, error correction, and so on | Frame |

![Four layers, application on top, then transport, network, and link](../../web/public/figures/network-layers.svg)

The network layer, as background:

- **A packet** is a header (source and target addresses, and a TTL that stops it from circling forever) plus a payload. Routers pass it from hop to hop.
- **No promises:** the network layer does not promise that a packet arrives, or the order of arrival.
- **NAT** lets a whole local network share one public address.

The rest of the chapter relies on the services given by the transport layer.

## Concepts of communication between processes

- **Host:** a station on the network, a computer connected to the network.
- **Server and client:** a server is a process that gives a service to other machines over the network. A client is a process that uses it. The server waits, and reacts only to the client's initiative.
- **IP address:** the address of a host on the network. The IP protocol of the network layer defines the address space as a number of 32 bits, displayed as four numbers in the range 0–255, for example `132.23.45.107`. You can also describe the address with a name such as `www.cs.bgu.ac.il`, when there is a name server, DNS, that translates such names into IP addresses.
  - IPv4 addresses are 32 bits. IPv6 addresses are 128 bits.
  - `127.0.0.1` (`localhost`) is the **loopback** address: a host uses it to send to itself, so two processes on one machine can talk through sockets in the same way.
  - `255.255.255.255` is used for a broadcast to all the computers on a network.
- **Communication:** exchanging information between two processes running on hosts. The basic unit of information that passes through the network's sub-layers is called a packet.
- **Socket:** the interface given by the transport layer to processes that want to manage communication in the application layer. This interface usually includes operations of sending or writing, and receiving or reading.
  - You can think of a socket as an "opening" of the process to the outside, through which it can receive or send information (like a mailbox, or a telephone receiver).
  - In terms of the implementation: when you receive a socket from the transport layer, following a call to the system, the operating system defines two arrays of bytes, "buffers", for it: one holds the bytes to send, and the other the bytes that arrived from the network. The transport layer then moves the bytes from the network into the receive buffer, and sends bytes from the write buffer to the network.
- **Port:** to let a process manage several conversations at once, with several processes, you mark the different sockets the process uses (one for each conversation). The port number serves this purpose, like a telephone number, or a mailbox number in a building. A port is a number from 0 to 65535.
- **A note:** in practice, communication between two processes, through two sockets, can be identified uniquely by this quadruple:

```text
<source host address, source host port, target host address, target port>

```

  - That is how one server port serves many clients at once: the server has a separate socket for each client, and an arriving segment is matched to its socket by the client's address and port.

:::definition id=def-host-port title="IP address and port" source="materials/lectures/Chapter 10 - Networking.pptx"

- **IP address:** the address that identifies a machine (a host) on the network.
- **Port:** a number that identifies one process or service on that host. Ports 1–1023 are reserved for well-known system services, such as HTTP on port 80 and FTP on port 21.
- **Together:** an IP address and a port identify exactly one endpoint of a conversation.
:::

## Two kinds of connection

The transport layer provides two kinds of connection between processes. When you write a program that sends information to another process, you ask the transport layer for a socket of one kind.

- **TCP (Transmission Control Protocol) is session-oriented,** like a phone call. The two sides first set up a connection, and the other side must be available at that moment. After that, bytes flow freely in both directions, with no need to state the address again.
- **UDP (User Datagram Protocol) is datagram-oriented,** like sending a letter. There is no connection, so every message carries the address, and the other side does not need to be connected right now.

| Property | TCP | UDP |
| --- | --- | --- |
| **Connection** | Connection-oriented (a session, set up by a handshake) | Connectionless |
| **Reliability** | Reliable (acknowledgment and retransmission) | Best-effort, "send and forget" |
| **Order of arrival** | Guaranteed | Not guaranteed |
| **What is carried** | A continuous byte stream | Individual datagrams (messages) |
| **Flow control** | Does not flood the receiver, and slows down when the network is loaded | Sends at its own pace |
| **Header** | Large, 20 to 60 bytes | Small, 8 bytes |
| **Who can receive** | One process (unicast) only | Also several processes (multicast and broadcast) |
| **Typical use** | When accuracy matters: email, HTTP, FTP | When speed matters more: streaming, VoIP, games |

**Reliability, in an example.** Messages A and B are sent.

- **Over TCP** you receive A, then B, with no errors (unless the network failed or a process crashed).
- **Over UDP** you may receive A or B or neither, or B before A. But whatever arrives is free of errors: you will not receive some other message C.

A connection can also be **buffered** (bytes are collected and then sent) or unbuffered, and **synchronous** (blocking: the sender waits for the answer) or asynchronous.

In most cases TCP is chosen, because of its reliability. UDP is chosen for its speed (video streaming, for example), or to send an alert to a group of processes.

TCP and UDP also differ in how the bytes reach the application.

- **TCP gives a stream of bytes.** A single read returns whatever bytes have arrived so far, which may be half a message or two messages at once.
- **So a TCP application must frame its messages.** It marks where each message ends, either with a delimiter (such as a newline) or with a length prefix, using an encoding both sides agree on. The two sides also decide when the conversation ends.
- **UDP has no connection.** There is no `accept`; the server simply receives datagrams from anyone.
- **A UDP datagram arrives whole or not at all.** It may be lost or arrive out of order, but it is never split or merged with another datagram.
- **UDP never sends again.** If the application needs every message, it must notice a missing answer by itself and send the message again.

## A print server over UDP and over TCP

The smallest useful client-server program: the client sends a string, and the server prints it. Writing it twice, once with each kind of connection, shows the difference.

### Over UDP: sending letters

UDP works like mail. There is no connection. The client puts the message in an "envelope" that carries the server's address, and drops it in the "mailbox".

**The client:**

```java
DatagramSocket socket = new DatagramSocket();              // my mailbox
byte[] data = "Hello World".getBytes();
DatagramPacket packet = new DatagramPacket(
    data, data.length,
    InetAddress.getByName("132.4.5.6"), 7000);             // the envelope: to whom
socket.send(packet);                                       // drop it in
socket.close();
```

**The server** opens a mailbox on its port, and keeps taking letters out of it.

```java
DatagramSocket socket = new DatagramSocket(7000);          // my mailbox, on port 7000
while (!Thread.currentThread().isInterrupted()) {
    byte[] buf = new byte[256];                            // room for one letter
    DatagramPacket packet = new DatagramPacket(buf, buf.length);
    socket.receive(packet);                                // wait for the next letter
    System.out.println(new String(buf, 0, packet.getLength()));
}
```

- **Each `receive` returns one whole message,** from whoever sent it.
- **The buffer size, 256, is part of the protocol:** a longer message would not fit.
- **To answer,** the server reads the sender's address from the packet it received. There is no connection to answer on.

```java
byte[] reply = "got it".getBytes();
socket.send(new DatagramPacket(reply, reply.length,
    packet.getAddress(), packet.getPort()));               // back to the sender
```

The client then calls `socket.receive` on its own socket to get the answer.

### Over TCP: a phone call

TCP works like a phone call. The client first connects, and then sends a **stream of bytes**, with no message boundaries.

**The client:**

```java
Socket socket = new Socket("132.4.5.6", 7000);             // dial
OutputStream out = socket.getOutputStream();
out.write("Hello World".getBytes());
out.write('\n');                                           // mark the end of the message
socket.close();                                            // hang up
```

Because a stream has no boundaries, the client must mark where the message ends. Here it uses a newline.

**The server** has a "switchboard", a `ServerSocket`, which answers each incoming call with a new `Socket` for that conversation.

```java
ServerSocket server = new ServerSocket(7000);              // the switchboard
while (!Thread.currentThread().isInterrupted()) {
    Socket socket = server.accept();                       // wait for a call
    InputStream in = socket.getInputStream();
    StringBuilder msg = new StringBuilder();
    int b;
    while ((b = in.read()) != '\n')                        // read until the end mark
        msg.append((char) b);
    System.out.println(msg);
    socket.close();
}
```

- **`accept` blocks** until a client connects, and returns a socket for that one client.
- **The server reads byte by byte** until it sees the newline, because a single `read` might return half a message, or a message and a half.

### Encoding text

A socket carries bytes, so text must be **encoded** into bytes on one side and **decoded** on the other. Different environments represent characters differently, so the two sides must use the same encoding.

- **Only the values 0 to 127 are the same in all encodings:** English letters, digits, punctuation, and control characters such as the newline.
- **UTF-8** uses one byte for those, and more bytes for other characters. For example `A` is the byte `41`, and the Hebrew letter א is the two bytes `D7 90`.

In Java, the socket's streams are wrapped in a reader and a writer that name the encoding:

```java
BufferedReader in = new BufferedReader(
    new InputStreamReader(socket.getInputStream(), "UTF-8"));
PrintWriter out = new PrintWriter(
    new OutputStreamWriter(socket.getOutputStream(), "UTF-8"), true);
```

- **`InputStreamReader`** turns incoming bytes into characters, and **`OutputStreamWriter`** turns characters into outgoing bytes. These two classes are where the charset is applied.
- **`BufferedReader`** adds `readLine`, and **`PrintWriter`** adds `println`. The `true` asks it to flush after every `println`.
- **With no charset named,** the reader or writer uses the default charset of the machine it runs on. A client that reads with the default and a server that writes UTF-8 may not agree, and then the client shows wrong characters.

With these wrappers the print server becomes a loop over lines, which ends when the client says `bye`:

```java
String message;
while ((message = in.readLine()) != null) {
    if (message.equals("bye")) break;
    System.out.println(message);
}
```

HTTP works the same way over TCP: the client writes lines of text, such as `GET / HTTP/1.0`, then a `Host:` line and an empty line, and reads the answer line by line.

:::problem id=worked-tcp-accept title="One accept" source="materials/lectures/Chapter 10 - Networking.pptx" kind=worked solution_origin=source
A second client connects while this server is blocked inside `read`. What happens, and what changes if the server loops back to `accept`?

```java
ServerSocket ss = new ServerSocket(80);
Socket first = ss.accept();          // client 1
InputStream in = first.getInputStream();
in.read(buf);                         // blocked here
// client 2 connects during the read
```

:::solution
- **What happens to client 2:** the operating system completes its connection and puts it in the listen backlog, a queue of connections waiting for `accept`.
- **Why nobody serves it:** the server's only thread is stuck in `read` for client 1, so no thread calls `accept`, and client 2 just waits.

```java
while (true) {
    Socket client = ss.accept();
    handle(client);    // returns only when this client is done
}
```

- **With an accept loop:** the server handles one client until it is finished, then calls `accept` again. Client 2 is served, but only after client 1's conversation ends.
- **The name of this pattern:** a single-threaded, or iterative, server.
- **Serving both at once:** that needs a separate thread for each client, or the non-blocking loop from [Server design and the reactor](topic:reactor).
:::
:::


:::check id=chk-tcp-udp
Which protocol preserves order and retransmits a lost segment?

- [ ] UDP
- [x] TCP
- [ ] IP

- **TCP** is the reliable protocol: it numbers the bytes, retransmits whatever is lost, and delivers everything in order.
- **UDP** keeps each datagram whole, but it does not retransmit and does not guarantee order.
- **IP** only routes packets between machines, and guarantees neither delivery nor order.
:::

### What is fixed in this design

The design above makes a number of specific decisions.

- **Encoding the strings into bytes** is done in a specific way (Java's default, with `getBytes`).
- **[For TCP] The decision how to mark the boundaries of messages** (with a newline as the delimiter).
- **The internal structure of a message** (one parameter: the string to print).
- **The server's reaction to receiving a message** (printing on the screen).
- **When the conversation with a client ends** (after one message).
- **The way the server handles several clients** (with threads, serially).
- ...

A first step is to move the protocol out of the server's loop, behind an interface:

```java
interface ServerProtocol {
    String processMessage(String msg);   // the answer, or null
    boolean isEnd(String msg);           // does this message end the conversation?
}
```

The loop then only reads a line, calls `processMessage`, sends the answer, and stops when `isEnd` is true. The communication code no longer knows what the messages mean.

So define a general server pattern that receives all the decisions above as parameters. That is the subject of [Server design and the reactor](topic:reactor).

## Other ways for processes to communicate

Sockets are one mechanism among several. The lecture names the others as an overview only:

- **On one computer:** pipes (anonymous and named), shared memory, signals, and semaphores or mutexes.
- **Also between computers:** message queues, memory-mapped files, file locking, and RPC (calling a function in another process, which needs serialization).

## Practice

:::problem id=ps9-tcp-udp title="A parking sign: TCP or UDP" source="materials/sessions/PS9 2026.pptx" kind=exercise solution_origin=derived
A sign at the entrance of a parking garage shows how many spots are free.

- **Every 2 seconds** the sign sends one short request to the garage's server, and the server sends back one short reply, such as `17`.
- **The sign uses UDP.** This is its code for one request:

```java
DatagramSocket socket = new DatagramSocket();
byte[] ask = "FREE? level2".getBytes();
socket.send(new DatagramPacket(ask, ask.length,
    InetAddress.getByName("10.0.0.7"), 9100));     // the request

byte[] buf = new byte[64];
DatagramPacket reply = new DatagramPacket(buf, buf.length);
socket.receive(reply);                              // blocks until a datagram arrives
show(new String(buf, 0, reply.getLength()));        // for example "17"
```

:::check id=ps9-tcp-udp-q1
Why does UDP fit this exchange?

- [ ] UDP sends a lost reply again by itself, so the sign never misses a number
- [ ] UDP gives the sign a stream of bytes, so it can read the number one digit at a time
- [x] UDP needs no handshake and keeps no connection, and each datagram arrives whole, so the exchange is just two datagrams

- **No setup:** UDP has no handshake and no connection state. The request is one datagram and the reply is one datagram.
- **No framing:** a datagram arrives whole or not at all, so `receive` returns exactly one reply.
- **What UDP does not do:** it never sends anything again. Here that is fine, because a fresh number comes 2 seconds later anyway.
:::

:::check id=ps9-tcp-udp-q2
The reply datagram is lost on its way to the sign. Which of these are true?

- [x] `socket.receive(reply)` keeps blocking, because nothing tells the sign that a datagram was lost
- [ ] UDP on the server notices the loss and sends the reply again
- [x] To recover, the sign must add its own timeout and send the request again by itself
- [ ] The sign may receive half of the reply, for example `1` instead of `17`

- **UDP is best-effort:** a datagram can be lost, and no side is told about it.
- **The sign cannot tell a lost reply from a slow server.** Unless it decides by itself to stop waiting and to send again, it waits in `receive` forever.
- **A datagram is never split:** whatever arrives is the whole message, free of errors.
:::

:::check id=ps9-tcp-udp-q3
The team rewrites the sign with TCP. It now opens `new Socket("10.0.0.7", 9100)`, writes the bytes of `FREE? level2`, and reads the reply from the socket's `InputStream`.

Before the first byte is sent, TCP {{=sets up a connection with a handshake|waits for the server to send a datagram|does nothing, the same as UDP}}.

If a part of the reply is lost on the way, {{=TCP sends it again by itself|the sign must send the request again|the sign receives the reply with a hole in it}}.

One `read` on the sign may return {{=half a reply, or two replies together|exactly one whole reply, always|the replies in a different order}}.

So the two sides must still agree on {{=a delimiter or a length prefix that marks where a reply ends|a port number for every reply|a timeout after every byte}}.

- **What TCP adds:** a connection, retransmission of what is lost, and bytes delivered in order. Either the reply arrives, or the sign sees the connection fail.
- **What TCP still leaves to the application:** TCP carries a stream of bytes with no message boundaries, so the application must frame each reply.
- **What TCP costs:** a handshake before any data, and connection state on both sides.
:::
:::

:::problem id=ps9-encoding title="Encoding at the two ends" source="materials/sessions/PS9 2026.pptx" kind=exercise solution_origin=derived
A server sends one line that holds the Hebrew letter א. In UTF-8 this letter is the two bytes `D7 90`.

**The server** names the charset:

```java
PrintWriter out = new PrintWriter(
    new OutputStreamWriter(socket.getOutputStream(), "UTF-8"), true);
out.println("א");                  // sends D7 90, and then a newline
```

**The client** does not name a charset:

```java
BufferedReader in = new BufferedReader(
    new InputStreamReader(socket.getInputStream()));
String line = in.readLine();
```

- **With no charset named,** `InputStreamReader` uses the default charset of the machine it runs on.
- **On the client's machine** the default charset is not UTF-8.

:::check id=ps9-encoding-q1
What does `line` hold on the client?

- [ ] The letter א, because TCP delivered both bytes with no errors
- [x] Wrong characters, because the bytes `D7 90` are decoded under a charset that is not UTF-8
- [ ] An empty string, because the socket drops bytes that the client's charset cannot show
- [ ] Nothing: `readLine` blocks forever, because the newline was encoded in UTF-8

- **The bytes arrive intact.** TCP does not know or care what they mean.
- **The decoding is wrong.** The client reads `D7 90` under another charset, so it shows other characters, not the letter the server sent.
- **The newline is in the range 0 to 127,** which is the same in all encodings, so `readLine` still finds the end of the line.
:::

:::check id=ps9-encoding-q2
Which change fixes the client on every machine?

- [ ] `new BufferedReader(new InputStreamReader(socket.getInputStream()), "UTF-8")`
- [x] `new BufferedReader(new InputStreamReader(socket.getInputStream(), "UTF-8"))`
- [ ] Leave the client as it is, and change the server to `new PrintWriter(socket.getOutputStream(), true)`

- **The charset belongs to `InputStreamReader`,** the class that turns bytes into characters. `BufferedReader` takes no charset.
- **Removing the charset from the server** makes it worse: now each side uses its own machine's default, and they match only by luck.
- **The rule:** both sides name the same charset explicitly.
:::

:::check id=ps9-encoding-q3
Which of these are true about the classes in the server's and the client's code?

- [x] `InputStreamReader` is the class that turns the incoming bytes into characters
- [x] `BufferedReader` receives characters, not bytes, and splits them into lines
- [ ] `PrintWriter` is the class that turns the server's characters into bytes
- [x] Two machines can have different default charsets, so code that names no charset may work on one machine and fail on another

- **On the way in:** `InputStreamReader` applies the charset, and `BufferedReader` then splits the characters into lines.
- **On the way out:** `OutputStreamWriter` applies the charset. `PrintWriter` only adds convenient methods such as `println` on top of it.
- **The default charset** is a property of the machine, not of the connection.
:::

:::check id=ps9-encoding-q4
After the fix, the client wants to answer with the letter ב, so that the server reads it correctly. Complete the client's writer.

```java
PrintWriter out = new PrintWriter(
    new {{=OutputStreamWriter|BufferedReader|InputStreamReader}}(socket.getOutputStream(), {{="UTF-8"|true|"\n"}}), true);
out.println("ב");
```

- **`OutputStreamWriter`** turns characters into bytes on the way out, so it is the class that gets the charset.
- **`"UTF-8"`** must be the same charset that the server's reader names.
- **The `true`** given to `PrintWriter` only asks it to flush after every `println`.
:::
:::

To sum up, processes talk through sockets given by the transport layer, and choose between UDP, which sends whole datagrams with no connection or guarantees, and TCP, which keeps a reliable, ordered stream of bytes over a connection.

- **Next:** [Server design and the reactor](topic:reactor) builds a general server out of the decisions this print server made by hand.
