---
id: networking
title: Communication between processes
blurb: "Why processes communicate, network layers, sockets and ports, and UDP versus TCP."
sources:
  - "materials/notes/lecture-notes.pdf"
  - "materials/lectures/lecture-10-networking.pptx"
  - "materials/sessions/ps-09.pptx"
  - "materials/sessions/ps-09-dolav.pptx"
---

In the chapters on concurrency, from [Threads](topic:concurrency) to [Synchronizers and liveness](topic:liveness), every program was **one process** with several threads inside it. The threads shared one memory, so they could work on the same objects. The hard part was to keep them from damaging those objects, and you learned to do that with locks and with `wait` and `notify`.

This chapter solves a different problem. Two programs that run as **separate processes**, usually on two different computers, have no shared memory at all. One cannot read a field of the other, and no lock can connect them. The only thing they can do is **send bytes to each other**. The chapter explains how that works, and what a program must decide when all it gets from the other side is bytes.

The chapter goes in this order:

1. **Why processes communicate,** and the client-server architecture that the rest of the course uses.
2. **The network:** its layers, and the words host, IP address, port, and socket.
3. **The two kinds of connection:** TCP, which works like a phone call, and UDP, which works like a letter.
4. **A print server,** written once with UDP and once with TCP, and followed step by step.
5. **Framing:** why one read from a TCP connection is not one message, and two ways to fix it.
6. **Encoding:** how text becomes bytes, and why both sides must use the same charset.
7. **What comes next:** the decisions that are fixed in the print server, and a short map of other ways to communicate.

## Why processes communicate

This section explains why threads are not enough, and shows the situations in which two processes must talk.

### What threads gave us, and where they stop

So far the course worked with one model of concurrency: several threads in one process. That model has three properties.

- **One memory space** for all the threads. They share one heap.
- **A stack of its own** for each thread.
- **Autonomy over the processor.** Even when several threads share one processor, each thread has its own values in the registers.

This model is not enough for many common applications. The reason is **isolation**: one process cannot reach the memory of another process. The two processes may even run on different computers, with different operating systems. So a thread in one process cannot call a method of an object that lives in another process, and cannot read its fields. The two processes must **exchange messages** instead.

### Three situations that need communication

**Situation 1: several processes on the same computer that cooperate.** This is the less common case. Two real examples:

- **An application that builds a timetable.** The scheduling engine, which solves all the constraints, is a process written in the logic language Prolog. The user interface is written in Java. The two are separate processes, so they need ongoing communication.
- **An application that manages a newsroom.** The application is written in C++, and includes a word processor. The spell check is done by a separate process, `ispell` or `aspell`, because a spell check in Hebrew is complex.

**Situation 2: two processes on different computers.** This is the common case, and it has two well-known shapes.

- **The client-server architecture.** One process, the server, gives a service. Other processes, the clients, ask for it.
- **The peer-to-peer architecture.** Every process talks directly to several others, and there is no central server.

**Situation 3: a cluster of computers in the cloud.** Many computers run one "big data" job together (cloud computing), or a complex algorithm that needs more concurrency than the number of threads that one process can have.

### The client-server architecture

This part of the course focuses on the client-server architecture, because it is the most common one. The everyday picture is a shop with a counter. The shopkeeper (the server) stands behind the counter and waits. A customer (the client) walks in and asks for something, and the shopkeeper answers. The shopkeeper never starts the conversation.

Here are two examples. In each one, look at who speaks first, and at the exact text that travels.

```text
Web Client  -- GET www.cs.bgu.ac.il/~spl212/a.html\n -->  Web Server
Web Client  <-------------- a.html -------------------  Web Server

Price Client -- GET-PRICE iphone4.1; -->  Price Server
Price Client <-- [<store17, 1500>, <store48, 1600>]; --  Price Server
```

The second example, step by step:

| Step | Price client | Price server |
| --- | --- | --- |
| 1 | | Waits for a request |
| 2 | Sends the text `GET-PRICE iphone4.1;` | |
| 3 | Waits for the answer | Receives the request, and looks up the prices |
| 4 | | Sends `[<store17, 1500>, <store48, 1600>];` |
| 5 | Receives the list of prices | Waits for the next request |

Two things are worth noticing. First, the client always starts, and the server only reacts. Second, the two sides agreed in advance on the form of the messages: the web request ends with a newline (`\n`), and the price request ends with `;`. Such an agreement is called a **protocol**. Much of this chapter is about the decisions that a protocol has to make.

The chapters that follow go through the communication problems of a server one by one, until they reach a general and efficient server pattern.

:::check id=chk-net-isolation
A Java process on one computer wants to use a result that a C++ process on another computer computed. What can it do?

- [ ] Read the field directly, because both programs are running
- [ ] Take a lock on the other process's object, and then read it
- [x] Ask for the result in a message, and receive the answer in a message

A process cannot reach the memory of another process. Locks and shared objects exist only inside one process. Between processes there are only messages.
:::

### Recap: why processes communicate

- Threads share one memory. Processes do not: each process is isolated.
- Isolated processes cooperate by exchanging messages.
- The common case is two processes on different computers, in the client-server architecture.
- The server waits and reacts. The client starts the conversation.
- A protocol is the agreement between the two sides on the form and the meaning of the messages.

## The network in layers

Communication between computers relies on several levels of service, one on top of the other. They are called **layers**. This section explains what each layer does, so that you know which one your program talks to.

### Sending a letter

To see why layers help, look at what happens when you send a letter to a friend.

| Step | Who | What they do |
| --- | --- | --- |
| 1 | The sender | Writes the letter, puts it in an envelope, and writes the two addresses on it |
| 2 | The sender | Drops the envelope in a mailbox |
| 3 | The post office | Collects the letters from the mailboxes, and brings them to the local post office |
| 4 | The post office | Sorts the letters by address, and moves them between post offices along a route that fits the address |
| 5 | The post office | Checks that no part was lost on the way |
| 6 | The receiver | Takes the letter out of the mailbox, reads it, and answers |

The sender knows nothing about trucks, sorting machines, or routes. The sender only knows one thing: how to use a mailbox. The post office, on its side, never reads the letter. Each side does its own job, and uses the other through a simple, fixed interface.

A computer network works the same way. Each layer has a defined job and a defined protocol. It **gives a service to the layer above it**, and **hides how it does it**.

### The four layers

The table lists the layers from the top, which is where your program is, to the bottom, which is the wire.

| Layer | Its job, in one line | Its unit of data |
| --- | --- | --- |
| **Application** | The programs we write, which talk to other processes | Message |
| **Transport** | A direct connection between two processes | Segment or datagram (דטגרם) |
| **Network** (also: internet) | Moving data across the network, from router to router | Packet |
| **Data link** (also: link, network access) | Moving bits from one node to its neighbor | Frame |

![Four layers, application on top, then transport, network, and link](../../web/public/figures/network-layers.svg)

**The application layer** is the layer we write in. It holds the applications: programs that rely on communication with other processes. An application does not touch the network itself. It uses an interface that the transport layer gives it, as a service of the run-time environment. That interface has operations to send (or write) and to receive (or read).

**The transport layer** gives the application layer the picture of a direct connection between two processes. It has two jobs. When information arrives at the computer, the transport layer brings it to the right place in the right local process. In the other direction, it takes information that a process sends, and passes it to the network layer. It also provides extra services, which you will see soon. The transport layer has two implementations: the protocols **TCP** and **UDP**.

**The network layer** moves units of information across the network, from one far node to another, along a route of **routers**. It implements the routing algorithms. It also defines the network addresses, called IP addresses.

**The data link layer** moves bits from one node to the node next to it. It also detects errors and corrects them.

### One message on its way down

Here is the letter picture again, with a real message. A process sends the text `Hello` to a process on another computer. Follow what each layer does on the sender's side.

| Step | Layer | What it does | The unit now |
| --- | --- | --- | --- |
| 1 | Application | Hands the bytes of `Hello` to the transport layer | Message |
| 2 | Transport | Marks which process sends and which process should receive | Segment or datagram |
| 3 | Network | Adds the addresses of the two computers, and chooses the next router | Packet |
| 4 | Data link | Moves the bits to the neighboring node | Frame |

On the receiver's computer the same steps happen in the opposite order, from the bottom up, until the transport layer hands the bytes of `Hello` to the right process.

### What each layer adds: encapsulation

How does a layer "mark" or "address" the data? It puts a **header** in front of what it got from the layer above, and does not look inside. This is called **encapsulation**, and it works like envelopes: each layer puts the previous envelope into a bigger one, and writes its own details on the outside.

Follow one real example. A user is logged in to a remote computer with SSH, a program for working on another machine. The user types `whoami` and presses Enter.

| Layer | What it adds | What travels now |
| --- | --- | --- |
| Application (SSH) | Encrypts the text | `[SSH data]` |
| Transport (TCP) | The two ports, 51514 to 22, and a sequence number | `[TCP [SSH data]]` |
| Network (IP) | The two IP addresses, `192.0.2.10` to `198.51.100.20` | `[IP [TCP [SSH data]]]` |
| Data link (Ethernet) | Two MAC addresses, and a check value at the end | `[Ethernet [IP [TCP [SSH data]]] check]` |

- **A MAC address** is the address of one network interface, the hardware that connects a machine to a link. The data link layer uses it to reach the **next** machine only.
- **The check value** at the end of the frame lets the receiver detect bits that were damaged on the link.
- **On the receiving computer** each layer opens its own envelope, and hands the contents up: Ethernet to IP, IP to TCP, TCP to SSH.

### From router to router

The client and the server are rarely on the same link. The packet passes through routers, and each router opens only the outer envelope. It reads the target IP address, chooses the next hop, and puts the same packet into a **new frame**.

Here is the packet above, on a route with two routers:

| Hop | Source MAC | Target MAC | Source IP | Target IP | TTL |
| --- | --- | --- | --- | --- | --- |
| Client to router 1 | client | router 1 | `192.0.2.10` | `198.51.100.20` | 64 |
| Router 1 to router 2 | router 1 | router 2 | `192.0.2.10` | `198.51.100.20` | 63 |
| Router 2 to server | router 2 | server | `192.0.2.10` | `198.51.100.20` | 62 |

- **The MAC addresses change at every hop.** They only say who passes the frame to whom on this link.
- **The IP addresses stay the same** from end to end. They say where the packet came from and where it is going. (A router that does NAT is the exception: it does replace an address.)
- **The TTL goes down by 1 at every router.** This number is explained next.

So three kinds of address answer three questions. The MAC address: which machine is next? The IP address: which computer is the target? The port: which conversation on that computer?

### What the network layer does not promise

Three facts about the network layer are useful background for the rest of the chapter.

**A packet is a header plus a payload.** The header holds the address of the source, the address of the target, and a number called TTL (time to live). Every router lowers the TTL by 1, and a packet whose TTL reaches 0 is thrown away, so a packet cannot go around in circles forever. The payload is the data itself. Routers pass the packet from hop to hop.

**The network layer makes no promises.** It does not promise that a packet arrives, and it does not promise the order in which packets arrive. Two packets that were sent one after the other may travel along different routes, and the second may arrive first, or not at all.

**NAT** lets a whole local network share one public address.

So if a program needs every byte to arrive, and in the right order, some layer above the network layer has to take care of it. That is one of the "extra services" of the transport layer. The rest of the chapter relies only on the services of the transport layer.

:::check id=chk-net-layers
A Java program sends a message to a process on another computer.

The program itself belongs to the {{=application|transport|network}} layer.

The interface it uses to send and receive is given by the {{=transport|network|data link}} layer.

Choosing a route of routers across the network is the job of the {{=network|transport|application}} layer.

Each layer uses only the layer under it. The application writes and reads, the transport layer connects two processes, and the network layer moves packets between computers.
:::

### Recap: the layers

- A network is built in layers. Each layer serves the layer above it and hides its own work.
- Application: our programs. Transport: a connection between two processes (TCP or UDP).
- Network: packets, routers, and IP addresses. Data link: bits between neighbors.
- The network layer does not promise arrival, and does not promise order.
- Each layer wraps the data in its own header. TCP adds ports, IP adds IP addresses, and Ethernet adds MAC addresses.
- At every hop the frame and its MAC addresses are new. The IP addresses stay, and the TTL goes down by 1.
- Our programs talk only to the transport layer.

## Addresses, ports and sockets

A letter needs an address, and so does a message between processes. This section defines the words that describe where a message goes.

### Host, server and client

A **host** is a station on the network: a computer that is connected to the network.

A **server** is a process that gives a service to other machines over the network. A **client** is a process that uses that service. The server waits, and reacts only when a client takes the initiative.

**Communication** means exchanging information between two processes that run on hosts. The basic unit of information that passes through the lower layers of the network is called a **packet**.

### The IP address: which computer

An **IP address** is the address of a host on the network. The IP protocol of the network layer defines the address as a number of 32 bits. It is written as four numbers, each in the range 0 to 255, for example `132.23.45.107`.

A few more facts about addresses:

- **Names instead of numbers.** An address can also be given as a name, such as `www.cs.bgu.ac.il`. A name server, called DNS, translates such names into IP addresses.
- **Two versions.** IPv4 addresses have 32 bits. IPv6 addresses have 128 bits.
- **Loopback.** The address `127.0.0.1`, also called `localhost`, is the loopback address. A host uses it to send to itself. So two processes on one machine can talk through sockets in exactly the same way as two processes on different machines.
- **Broadcast.** The address `255.255.255.255` is used to send to all the computers on a network.
- **Reserved.** The address `0.0.0.0` stands for the default network. It is not the address of any particular host.

### The port: which conversation on that computer

An IP address gets a message to the right computer. But many processes run on one computer, and one process may hold several conversations at once. Something must say which of them the message is for.

That is the job of the **port**. Think of an apartment building. The street address brings the mail carrier to the building, and the mailbox number says which mailbox in the building. The IP address is the street address, and the port is the mailbox number. A telephone number works as a picture too.

A port is a number from 0 to 65535. A process marks each of its conversations with a port number, so it can manage several conversations, with several processes, at the same time.

:::definition id=def-host-port title="IP address and port" source="materials/lectures/lecture-10-networking.pptx"

- **IP address:** the address that identifies a machine (a host) on the network.
- **Port:** a number that identifies one process or service on that host. Ports 1–1023 are reserved for well-known system services, such as HTTP on port 80 and FTP on port 21.
- **Together:** an IP address and a port identify exactly one endpoint of a conversation.
:::

### The socket: the opening of a process

A **socket** is the interface that the transport layer gives to a process that wants to communicate. It usually has operations to send (or write) and to receive (or read).

You can think of a socket as an **opening** of the process to the outside world. Through it, the process sends information out and gets information in. A mailbox is such an opening, and so is a telephone receiver.

Inside, a socket is two arrays of bytes. When a process asks the system for a socket, the operating system creates two **buffers** for it:

- a **send buffer**, which holds the bytes that the process wrote and that still have to go out,
- a **receive buffer**, which holds the bytes that arrived from the network and that the process has not read yet.

The transport layer does the moving. It sends the bytes of the send buffer to the network, and it puts the bytes that arrive from the network into the receive buffer.

Follow two bytes, `H` and `i`, from a client to a server.

| Step | What happens | Client's send buffer | Server's receive buffer |
| --- | --- | --- | --- |
| 1 | The client writes `Hi` to its socket | `H i` | empty |
| 2 | The transport layer sends the bytes over the network | empty | empty |
| 3 | The bytes arrive at the server's computer | empty | `H i` |
| 4 | The server reads from its socket | empty | empty |

Notice steps 1 and 4. **Writing** only puts bytes in a buffer, and **reading** only takes bytes out of a buffer. The program never sees the network itself. This will matter in the section on framing: a read gives the program whatever is in the receive buffer at that moment.

### One server port, many clients

A web server listens on one port, and still serves many clients at the same time. How does an arriving message find the right conversation?

The answer is that a conversation between two sockets is identified by four values together:

```text
<source host address, source host port, target host address, target port>
```

The server has a **separate socket for each client**. When a segment arrives, it is matched to its socket by the address and the port of the client that sent it.

For example, a server runs on host `132.4.5.6` and listens on port 7000. Three conversations are open.

| Conversation | Client address | Client port | Server address | Server port |
| --- | --- | --- | --- | --- |
| 1 | `10.0.0.5` | 51000 | `132.4.5.6` | 7000 |
| 2 | `10.0.0.5` | 51001 | `132.4.5.6` | 7000 |
| 3 | `10.0.0.9` | 51000 | `132.4.5.6` | 7000 |

The server's address and port are the same in all three rows. Conversations 1 and 2 come from the same computer, and differ in the client's port. Conversations 1 and 3 have the same client port, and differ in the client's address. No two rows are equal in all four values, so every arriving segment belongs to exactly one conversation.

:::check id=chk-net-port
Two browser windows on the same computer are connected to the same web server, on port 80. How does the server tell the two conversations apart?

- [ ] By the server's port, which is different for each window
- [ ] By the client's IP address
- [x] By the client's port, which is different for each window

The server's address and port are the same for both, and so is the client's address. Only the client's port differs. All four values together identify a conversation.
:::

### Recap: addresses, ports and sockets

- A host is a computer on the network. Its IP address says which computer.
- A port, from 0 to 65535, says which conversation or service on that computer.
- A socket is the opening of a process to the network. It has a send buffer and a receive buffer.
- Writing puts bytes in a buffer, and reading takes bytes from a buffer. The transport layer moves them.
- A conversation is identified by four values: the address and port of both sides.

## Two kinds of connection: TCP and UDP

The transport layer offers two kinds of connection between processes. When you write a program that sends information to another process, you ask the transport layer for a socket of one of the two kinds. This section compares them.

### A phone call and a letter

**TCP (Transmission Control Protocol) is session-oriented, like a phone call.** The two sides first set up a connection, and the other side must be available at that moment. After that, bytes flow freely in both directions, and nobody has to say the address again. At the end, the sides hang up.

**UDP (User Datagram Protocol) is datagram-oriented, like sending a letter.** There is no connection. Every message carries the address of its target, like an envelope. The other side does not have to be connected at this moment.

The two pictures already tell you most of the differences. In a phone call, you know that the other side hears you, and hears your words in the order you said them. With letters, a letter may get lost, and a letter that was sent second may arrive first. But a letter always arrives as one whole letter.

### Reliability, with two messages

Suppose a process sends message A, and then message B. What can the other side receive?

| Sent over | What the receiver may get |
| --- | --- |
| TCP | A, then B. Always both, always in this order, with no errors (unless the network failed or a process crashed) |
| UDP | A then B, or B then A, or only A, or only B, or nothing |

Even with UDP, whatever arrives is free of errors. The receiver will never get some other message C that nobody sent. UDP may lose a message or change the order, but it does not damage a message.

How does TCP keep its promise over a network layer that promises nothing? It numbers the bytes. The receiver acknowledges what it got, and the sender sends again whatever was not acknowledged. The receiver puts the bytes back in order before the program reads them. UDP does none of this. It sends and forgets.

### The handshake

"First set up a connection" has an exact meaning in TCP. Before the first byte of data, the two sides exchange three short messages, called the **three-way handshake**.

| Step | Who sends | Message | Meaning |
| --- | --- | --- | --- |
| 1 | Client | SYN | "I want to connect" |
| 2 | Server | SYN + ACK | "I agree, and I heard you" |
| 3 | Client | ACK | "I heard you too" |

After step 3 both sides know that the other one is there and can hear them. Only then does data flow. In Java, `new Socket(host, port)` performs the handshake, and returns when the connection is ready.

The headers show the same difference between the two protocols:

- **A TCP header** holds the two ports, a **sequence number** (which bytes these are), an **acknowledgment number** (which bytes have arrived), a **window size** (how much more the receiver has room for), a checksum, and flags such as SYN and ACK.
- **A UDP header** holds only the two ports, the length, and a checksum. With no numbers in it, UDP has no way to notice a missing datagram or to restore the order.

### What reaches the application

TCP and UDP also differ in the **form** in which the data reaches the program. This difference shapes all the code in the rest of the chapter.

**TCP gives a stream of bytes.** The bytes arrive in order, but with no marks between messages. A single read returns whatever bytes have arrived so far. That may be half a message, or two messages together. So an application that uses TCP must mark the boundaries of its messages by itself. This is called **framing**, and it has a section of its own below.

**UDP gives whole datagrams.** A datagram arrives whole or not at all. It may be lost, and it may arrive out of order, but it is never split in two and never merged with another datagram. There is also no connection, so a UDP server does not accept anyone. It simply receives datagrams from whoever sends them.

**UDP never sends again.** If the application needs every message, the application itself must notice that an answer is missing, and send the message again.

### The full comparison

The table puts all the differences side by side.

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

**Which one to choose?** In most cases TCP is chosen, because of its reliability. UDP is chosen for its speed, for example in video streaming, where a lost picture is better than a late one. UDP is also chosen to send an alert to a whole group of processes at once.

Two more words describe a connection. A connection can be **buffered**, which means that bytes are collected and then sent together, or unbuffered. And it can be **synchronous**, also called blocking, which means that the sender waits for the answer, or asynchronous.

:::check id=chk-tcp-udp
Which protocol preserves order and retransmits a lost segment?

- [ ] UDP
- [x] TCP
- [ ] IP

- **TCP** is the reliable protocol: it numbers the bytes, retransmits whatever is lost, and delivers everything in order.
- **UDP** keeps each datagram whole, but it does not retransmit and does not guarantee order.
- **IP** only routes packets between machines, and guarantees neither delivery nor order.
:::

### Recap: TCP and UDP

- TCP is a phone call: a connection first, then a reliable, ordered stream of bytes.
- The connection is set up by a three-way handshake: SYN, SYN + ACK, ACK.
- UDP is a letter: no connection, every datagram carries the address, and nothing is guaranteed.
- A UDP datagram arrives whole or not at all. A TCP stream has no message boundaries.
- UDP never sends again. An application that needs every message must do that itself.
- TCP is the usual choice. UDP is for speed, and for sending to a group.

## A print server over UDP

Now to code. The example is the smallest useful client-server program: **the client sends a string, and the server prints it.** We write it twice, once with each kind of connection, and the two versions show the difference between the kinds. UDP comes first, because it is shorter.

### The UDP client: one letter

UDP works like mail. There is no connection. The client puts the message in an envelope that carries the server's address, and drops it in the mailbox.

In the code, look for three things: the mailbox (`DatagramSocket`), the envelope (`DatagramPacket`), and the address on the envelope.

```java
DatagramSocket socket = new DatagramSocket();              // my mailbox
byte[] data = "Hello World".getBytes();
DatagramPacket packet = new DatagramPacket(
    data, data.length,
    InetAddress.getByName("132.4.5.6"), 7000);             // the envelope: to whom
socket.send(packet);                                       // drop it in
socket.close();
```

Line by line:

1. `new DatagramSocket()` opens a UDP socket for the client. The client did not ask for a specific port, so the system gives it a free one.
2. `getBytes()` turns the text into an array of bytes. A network carries bytes, not strings. The section on encoding comes back to this line.
3. `new DatagramPacket(...)` builds the envelope. It holds the bytes, their number, and the target: the host `132.4.5.6` and the port 7000.
4. `send` hands the datagram to the transport layer. The client does not wait for anything, and does not know whether the datagram will arrive.

### The UDP server: a mailbox on a port

The server opens a mailbox on a known port, and keeps taking letters out of it. In the code, look at the port number, and at the buffer that is prepared **before** the letter arrives.

```java
DatagramSocket socket = new DatagramSocket(7000);          // my mailbox, on port 7000
while (!Thread.currentThread().isInterrupted()) {
    byte[] buf = new byte[256];                            // room for one letter
    DatagramPacket packet = new DatagramPacket(buf, buf.length);
    socket.receive(packet);                                // wait for the next letter
    System.out.println(new String(buf, 0, packet.getLength()));
}
```

The server asks for port 7000, because clients must know where to send. Then, in a loop, it prepares an empty array of 256 bytes, wraps it in an empty packet, and calls `receive`. The call **blocks** until a datagram arrives. When it returns, the bytes of the datagram are in `buf`, and `packet.getLength()` says how many of them there are. The server turns exactly that many bytes back into a string, and prints it.

The loop condition uses `isInterrupted()`, the cancellation mechanism from [Synchronizers and liveness](topic:liveness), so the server can be asked to stop.

### One message from the client to the screen

Follow the string `Hello World`, which is 11 bytes long.

| Step | Client | Server |
| --- | --- | --- |
| 1 | | Opens a socket on port 7000, and blocks in `receive` |
| 2 | Opens a socket. The system gives it a free port, for example 51000 | Blocked |
| 3 | Builds a packet: 11 bytes, to `132.4.5.6`, port 7000 | Blocked |
| 4 | `send`: the datagram leaves | Blocked |
| 5 | Closes its socket | The datagram arrives. `receive` returns, and `getLength()` is 11 |
| 6 | | Prints `Hello World`, and blocks in `receive` again |

Three points about this server:

- **Each `receive` returns one whole message,** from whoever sent it. The server never has to look for the end of a message. If two clients send at the same time, the server gets two separate datagrams, one after the other.
- **The buffer size, 256, is part of the protocol.** A longer message would not fit in the buffer. So the two sides must agree on a maximal length of a message.
- **Step 4 may fail silently.** If the datagram is lost on the way, the server prints nothing, and the client never finds out.

### Answering the sender

Suppose the server wants to send an answer. There is no connection to answer on. But every datagram that arrives carries the address and the port of its sender, like the return address on an envelope. The server reads them from the packet that it received, and writes them on a new envelope.

```java
byte[] reply = "got it".getBytes();
socket.send(new DatagramPacket(reply, reply.length,
    packet.getAddress(), packet.getPort()));               // back to the sender
```

In the trace above, `packet.getPort()` is 51000, the port that the system gave to the client. To get the answer, the client calls `socket.receive` on its own socket, and of course it must not close the socket before that.

:::check id=chk-net-udp-server
A UDP print server is blocked in `receive`. Two clients each send one datagram at almost the same moment.

- [ ] The server must accept each client before it can read from it
- [ ] One `receive` may return the two messages glued together
- [x] Two calls to `receive` return the two messages, each one whole

UDP has no connection and no accept. A datagram is never merged with another one, so each `receive` returns exactly one message.
:::

### Recap: the UDP print server

- The client builds a packet with the data and the target address, and sends it. No connection.
- The server opens a socket on a known port, and calls `receive` in a loop.
- Each `receive` returns one whole datagram. The maximal size of a message is part of the protocol.
- To answer, the server takes the sender's address and port from the packet it received.
- A lost datagram is simply lost. Nobody is told.

## A print server over TCP

The same program again, this time with TCP. The code is a little longer, because there is a connection to set up, and because TCP gives a stream of bytes with no message boundaries.

### The TCP client: dial, talk, hang up

TCP works like a phone call. The client first connects, then sends bytes, then closes. In the code, look at the line that marks the end of the message.

```java
Socket socket = new Socket("132.4.5.6", 7000);             // dial
OutputStream out = socket.getOutputStream();
out.write("Hello World".getBytes());
out.write('\n');                                           // mark the end of the message
socket.close();                                            // hang up
```

Line by line:

1. `new Socket("132.4.5.6", 7000)` dials. It sets up a connection to port 7000 on that host. If no server is listening there, this line fails. After it succeeds, the address is never mentioned again.
2. `getOutputStream()` gives the stream on which the client writes bytes to the server.
3. The first `write` sends the 11 bytes of the text.
4. The second `write` sends one more byte, a newline. A stream has no boundaries, so the client must mark where its message ends. Here the two sides agreed that a newline is the mark.
5. `close` hangs up.

### The TCP server: what accept does

A TCP server has **two kinds of socket**, and the difference between them is the main idea of this page.

Think of an office with a switchboard. The office has one public telephone number. When a call comes in, the operator at the switchboard does not talk to the caller. The operator passes the call to a free line, and goes back to waiting for the next call. The conversation itself takes place on that line.

- The switchboard is a **`ServerSocket`**. It listens on the server's port. No data passes through it. Its only job is to receive new connections.
- The line is an ordinary **`Socket`**, one for each client. The bytes of the conversation with that client pass through it.

The method **`accept`** connects the two. It blocks until a client connects, and then returns a new `Socket` for the conversation with that one client.

In the code, look at the two sockets, and at the loop that reads until the end mark.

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

The outer loop handles one client in each round. `accept` returns the socket of the next client. The inner loop reads **one byte at a time** with `in.read()`, and adds each byte to `msg`, until it sees the newline. Then the server prints the message, closes this client's socket, and goes back to `accept`.

Why one byte at a time? Because a read of many bytes might return half a message, or a message and a half. The section on framing shows exactly how that happens.

### One connection from dial to hang up

Follow the same string, `Hello World`.

| Step | Client | Server |
| --- | --- | --- |
| 1 | | Creates a `ServerSocket` on port 7000, and blocks in `accept` |
| 2 | `new Socket(...)`: connects to port 7000 | `accept` returns a new `Socket` for this client |
| 3 | Writes the 11 bytes of `Hello World` | Reads `H`, `e`, `l`, ... one byte at a time, and collects them |
| 4 | Writes `\n` | Reads `\n`. The inner loop ends |
| 5 | Closes its socket | Prints `Hello World`, and closes the client's socket |
| 6 | | Blocks in `accept` again, and waits for the next client |

Compare this with the UDP trace. There, the server had one socket for everyone, and each `receive` gave a whole message. Here, the server gets a private socket for each client, and has to find the end of the message by itself.

### A second client arrives

The server above has one thread, and it blocks in two places: in `accept`, and in `read`. The worked example below asks what happens to a second client that connects while the server is busy with the first one.

:::problem id=worked-tcp-accept title="One accept" source="materials/lectures/lecture-10-networking.pptx" kind=worked solution_origin=source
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

In the picture of the office: a second caller is not refused. The call waits on hold. But the only worker in the office is busy on the first line, so nobody picks it up until the first conversation is over.

:::check id=chk-net-accept
A TCP server calls `accept` on its `ServerSocket`, and a client connects.

`accept` returns {{=a new socket for this one client|the server socket itself|the first message of the client}}.

The bytes of the conversation are then read from {{=the socket that accept returned|the server socket}}.

While no client connects, a call to `accept` {{=blocks|returns null at once|ends the server}}.

The server socket only receives new connections. Every client gets a socket of its own, and the data flows through that socket.
:::

### Recap: the TCP print server

- The client connects with `new Socket(host, port)`, writes bytes, and closes.
- The server has a `ServerSocket` that only listens, and one `Socket` for each client.
- `accept` blocks until a client connects, and returns the socket for that client.
- The server must find the end of each message by itself. Here it reads until a newline.
- A server with one thread serves one client at a time. Other clients wait in a queue.

## Framing: a TCP read is not one message

This section explains the most surprising property of TCP, and the two usual ways to handle it.

### A stream has no boundaries

Think of a conveyor belt in a factory. A worker at one end puts letter tiles on the belt: first the tiles of one word, then the tiles of the next word. A worker at the other end picks up, from time to time, **all the tiles that have reached the end so far**. Nothing on the belt says where one word ends and the next one starts. The second worker may pick up half a word, or a word and a half.

A TCP connection is that belt. The sender writes bytes into its send buffer. The transport layer cuts them into segments as it sees fit, and sends them. The bytes arrive in the receive buffer of the other side, a few at a time. A read returns the bytes that are in the receive buffer **at that moment**. TCP promises that the bytes arrive, and that they arrive in order. It promises nothing about how they are grouped.

### A naive attempt: one read for one message

Suppose the client sends two messages on one connection, `Hello World` and then `Bye`, each followed by a newline. The naive server assumes that every read returns exactly one message. In the code, look at what `read` returns.

```java
byte[] buf = new byte[256];
int n = in.read(buf);                          // n = how many bytes were read
System.out.println(new String(buf, 0, n));     // "one message"
```

The call `in.read(buf)` copies into `buf` the bytes that are available now, up to 256 of them, and returns how many it copied. Here is one possible run. The client wrote 16 bytes in total: `Hello World\n` (12 bytes) and `Bye\n` (4 bytes).

| Step | What arrives | Receive buffer of the server | What the server's read returns |
| --- | --- | --- | --- |
| 1 | The first 7 bytes | `Hello W` | |
| 2 | The server reads | empty | `Hello W` (7 bytes) |
| 3 | The other 9 bytes | `orld\nBye\n` | |
| 4 | The server reads | empty | `orld\nBye\n` (9 bytes) |

The server printed `Hello W` as its first message, and `orld`, a line break, and `Bye` as its second. Both are wrong. The first read returned **half a message**, and the second returned **a message and a half**.

On another run, all 16 bytes may arrive before the first read, and then one read returns both messages together. On a third run, the first read may return exactly `Hello World\n`, and the program seems to work. That is what makes this bug dangerous: the naive server often works when you try it, and fails later.

The conclusion is the rule of this section. **An application that uses TCP must frame its messages.** Framing means that the sender marks where each message ends, in a way that both sides agreed on, and the receiver collects bytes until it has a whole message. There are two usual ways to do it.

### Fix 1: a delimiter

A **delimiter** is a special byte that marks the end of a message. The print server uses a newline. The receiver reads bytes and collects them, and when it sees the delimiter, it knows that one message is complete.

Run the same 16 bytes through the server that reads one byte at a time until `\n`.

| Step | Byte read | Collected so far | Action |
| --- | --- | --- | --- |
| 1 to 11 | `H`, `e`, ... , `d` | `Hello World` | Keep reading |
| 12 | `\n` | `Hello World` | A whole message: print it, and start again |
| 13 to 15 | `B`, `y`, `e` | `Bye` | Keep reading |
| 16 | `\n` | `Bye` | A whole message: print it |

It no longer matters how the bytes were grouped on the way. If only 7 bytes have arrived, the server reads those 7, and then its next `read` blocks until more bytes come. The boundaries of the messages are now in the data itself.

A delimiter has one condition: the delimiter must never appear **inside** a message. With a newline as the delimiter, a message cannot contain a line break.

### Fix 2: a length prefix

The second way is to send the **length** of the message before the message itself. The receiver first reads the length, and then reads exactly that many bytes.

For example, suppose the two sides agree that every message starts with one byte that holds its length. The messages `Hello` and `Bye` then travel like this:

```text
5 H e l l o 3 B y e
```

The receiver works in two steps, again and again.

| Step | The receiver reads | What it learns |
| --- | --- | --- |
| 1 | One byte: 5 | The next message has 5 bytes |
| 2 | Bytes until it has 5: `Hello` | The first message is `Hello` |
| 3 | One byte: 3 | The next message has 3 bytes |
| 4 | Bytes until it has 3: `Bye` | The second message is `Bye` |

In steps 2 and 4 the receiver may need several reads. If a read returns only `Hel`, the receiver keeps the 3 bytes and reads again, until it has all 5.

A length prefix allows any byte inside the message, including a newline. Its price is that the sender must know the length of the message before it sends the first byte.

Whichever way is chosen, **both sides must choose the same one**, and it must be defined on bytes, with an encoding that both sides agree on. The two sides also have to decide **when the conversation ends**: after one message, or when one side sends a special message such as `bye`, or when one side closes the connection.

:::trap
UDP does not need any of this. A datagram arrives whole or not at all, so one `receive` is always one message. Framing is the price of TCP's stream. Do not write a TCP server that assumes "one read is one message", even if it works when you try it.
:::

:::check id=chk-net-framing
A TCP client writes `ab\n` and then `cd\n` on one connection. The server calls `read` with a large buffer. Which of these can the **first** read return?

- [ ] Only `ab\n`, because TCP keeps each write as one unit
- [ ] Only `ab\ncd\n`, because TCP waits until everything arrives
- [x] `a`, or `ab\n`, or `ab\nc`, or `ab\ncd\n`: any first part of the six bytes

TCP keeps the order of the bytes, so a read always returns a first part of what has not been read yet. How long that part is depends on what has arrived so far. The newlines let the server find the messages anyway.
:::

### Recap: framing

- TCP delivers a stream of bytes in order, with no message boundaries.
- One read may return half a message, or several messages together.
- A delimiter marks the end of each message. It may not appear inside a message.
- A length prefix says how many bytes the next message has. The receiver reads until it has them all.
- Both sides must agree on the framing, and on when the conversation ends.

## Encoding text into bytes

A socket carries bytes. The print server sends text. This section explains the step between the two, and the bug that appears when the two sides do it differently.

### Characters are not bytes

Text has to be **encoded** into bytes on the sending side, and **decoded** back into characters on the receiving side. An **encoding**, also called a **charset**, is the table that says which bytes stand for which character.

Think of two people who pass notes written in a number code, where every letter is replaced by a number. The note is useful only if both people hold the same code table. With two different tables, the numbers arrive perfectly, and the reader still reads nonsense.

Different environments represent characters differently, so the two sides of a connection must use the same encoding. Two facts help:

- **Only the values 0 to 127 are the same in all encodings.** These are the English letters, the digits, the punctuation marks, and the control characters, such as the newline.
- **UTF-8** uses one byte for each of those, and more bytes for other characters.

Here are some characters in UTF-8. The bytes are written in hexadecimal.

| Character | Bytes in UTF-8 | Number of bytes |
| --- | --- | --- |
| `A` | `41` | 1 |
| newline | `0A` | 1 |
| א | `D7 90` | 2 |
| ₪ | `E2 82 AA` | 3 |
| 😊 | `F0 9F 98 8A` | 4 |

So the text `Aא` followed by a newline travels as four bytes: `41 D7 90 0A`. Notice that the number of characters (three) is not the number of bytes (four). Framing by length counts bytes, not characters.

**How does the reader know where a character ends?** The first byte of each character says how many bytes it has. A byte below `80` is a whole character. A first byte of the form `D7` starts a character of two bytes, `E2` three, and `F0` four. For example, the stream `41 D7 90 F0 9F 98 8A 42` is read like this:

| Bytes taken | Character |
| --- | --- |
| `41` | `A` |
| `D7 90` | א |
| `F0 9F 98 8A` | 😊 |
| `42` | `B` |

One read from a TCP stream may end after `D7`, in the middle of a letter. So collect the bytes of the whole message first, and decode them after that.

### When the two sides disagree

A server encodes the line `א` with UTF-8, and a client decodes it with a different charset, one that uses one byte for every character.

| Step | Server | On the wire | Client |
| --- | --- | --- | --- |
| 1 | Uses UTF-8 to encode א | `D7 90 0A` | |
| 2 | | | Receives the three bytes, with no error |
| 3 | | | Decodes `D7` as one character, and `90` as another character |
| 4 | | | Decodes `0A` as a newline, correctly |
| 5 | | | Has a line of two wrong characters instead of א |

Nothing was lost on the way. TCP delivered every byte. The mistake is in the reading: the client used a different table. The newline survived, because its value is under 128, and those values are the same everywhere. This is why a newline is a safe delimiter.

**The same mistake with a Hebrew file.** Hebrew has an older charset, `windows-1255`, which uses one byte for every Hebrew letter. The practical session saves one sentence twice, once in each charset, and reads each file with several charsets. This is what happens to its first word, שלום:

| The bytes were written in | Read as UTF-8 | Read as windows-1255 | Read as windows-1252 (Western Europe) |
| --- | --- | --- | --- |
| UTF-8: `D7 A9 D7 9C D7 95 D7 9D` | שלום | Eight wrong characters | Eight wrong characters, most of them `×` pairs |
| windows-1255: `F9 EC E5 ED` | `����` | שלום | `ùìåí` |

- **Only the matching charset gives the word back.** No exception is thrown in any of the other cases.
- **The bytes do not say which charset they are in.** The two sides have to agree on it, as part of the protocol.
- **The sign `�`** means "these bytes are not legal in this charset". The original bytes are gone from the decoded text, so saving it again loses the word for good.

### Naming the charset in Java

In the first version of the print server, the client called `getBytes()` with no argument. That call uses the default charset of the machine it runs on. If the server's machine has a different default, the two sides disagree.

The fix is to **name the charset on both sides**. In Java, the socket's byte streams are wrapped in a reader and a writer that name the encoding. In the code, look at where `"UTF-8"` appears.

```java
BufferedReader in = new BufferedReader(
    new InputStreamReader(socket.getInputStream(), "UTF-8"));
PrintWriter out = new PrintWriter(
    new OutputStreamWriter(socket.getOutputStream(), "UTF-8"), true);
```

Each line is a chain of three objects, one inside the other. Read the input chain from the inside out.

| Object | What it gives | Works with |
| --- | --- | --- |
| `socket.getInputStream()` | The raw bytes that arrive | Bytes |
| `InputStreamReader` | Turns the incoming bytes into characters, with the named charset | Bytes to characters |
| `BufferedReader` | Adds `readLine`, which returns one whole line | Characters |

The output chain is the mirror picture. `socket.getOutputStream()` takes raw bytes. `OutputStreamWriter` turns characters into outgoing bytes, with the named charset. `PrintWriter` adds `println`. The `true` at the end asks the `PrintWriter` to flush after every `println`, so that the line really leaves and does not sit in a buffer.

The charset is applied in exactly two classes: **`InputStreamReader`** and **`OutputStreamWriter`**. These are the two places where bytes and characters meet. If no charset is named there, the reader or the writer uses the default charset of the machine it runs on. A client that reads with its default, and a server that writes UTF-8, may not agree, and then the client shows wrong characters.

### The print server as a loop over lines

The wrappers solve two problems together. `InputStreamReader` handles the encoding. And `readLine` handles the framing: it collects characters until the end of a line, so the loop that read one byte at a time is no longer needed.

With the wrappers, the server can also keep one conversation open for many messages. In the code, look at the two ways in which the loop can end.

```java
String message;
while ((message = in.readLine()) != null) {
    if (message.equals("bye")) break;
    System.out.println(message);
}
```

`readLine` returns the next whole line, without the newline. It returns `null` when the client closed the connection. So the conversation ends in one of two ways: the client closes, or the client sends the line `bye`. This is the decision "when does the conversation end" from the section on framing, written as code.

HTTP works the same way over TCP. The client writes lines of text, such as `GET / HTTP/1.0`, then a `Host:` line and an empty line, and reads the answer line by line.

:::check id=chk-net-encoding
A server writes text through an `OutputStreamWriter` that names UTF-8. A client reads it through an `InputStreamReader` that names no charset.

- [ ] The client always reads correct text, because TCP is reliable
- [x] English letters and newlines are read correctly, and other characters may come out wrong
- [ ] The client's `readLine` never returns, because the newline is not recognized

The bytes arrive intact, but the client decodes them with its machine's default charset. Values 0 to 127 mean the same in all encodings. Any other character may be decoded as something else.
:::

### Recap: encoding

- A socket carries bytes. Text is encoded into bytes, and decoded back, with a charset.
- Values 0 to 127 are the same in all encodings. Other characters are not.
- In UTF-8, `A` is one byte, and א is the two bytes `D7 90`.
- Name the same charset on both sides, in `InputStreamReader` and in `OutputStreamWriter`.
- `BufferedReader.readLine` and `PrintWriter.println` give a server that works line by line.

## From this server to a general server

The print server works, but everything about it is written directly into its loop. This last part looks at what was decided on the way.

### What is fixed in this design

The design made a number of specific decisions.

- **How strings are encoded into bytes** (at first with Java's default, through `getBytes`).
- **For TCP, how the boundaries of messages are marked** (with a newline as the delimiter).
- **The internal structure of a message** (one parameter: the string to print).
- **How the server reacts to a message** (it prints it on the screen).
- **When the conversation with a client ends** (in the first version, after one message).
- **How the server handles several clients** (one after the other).

A different server would decide differently on every line. A server for prices needs another message structure and another reaction. A server for a chat needs to serve many clients at once. If each of them is written from the beginning, the same communication code is written again and again, mixed with the logic of each server.

### Moving the protocol out of the loop

A first step is to take the protocol out of the server's loop, and to put it behind an interface. In the code, look at the two questions that the loop will ask the protocol.

```java
interface ServerProtocol {
    String processMessage(String msg);   // the answer, or null
    boolean isEnd(String msg);           // does this message end the conversation?
}
```

The loop then does only four things: it reads a line, calls `processMessage`, sends the answer if there is one, and stops when `isEnd` returns true. The communication code no longer knows what the messages mean. A print server and a price server can share the same loop, and differ only in the object that implements `ServerProtocol`.

### When the protocol and the client do not match

A server can be correct line by line, and still leave a client stuck. The practical session's echo server shows two cases worth remembering. Its protocol returns `null` for the message `ping`, and for any other line it repeats the last three letters. Its client sends a line, and then always waits for one line back.

**A reply that never comes.** The client sends `ping`. The protocol returns `null`, so the server sends nothing, and goes back to reading.

| | Client | Server |
| --- | --- | --- |
| Now | Blocked in `readLine`, waiting for the reply | Blocked in `readLine`, waiting for the next message |

Each side waits for the other, and neither will ever send. It is the deadlock of [Synchronizers and liveness](topic:liveness), between two processes. So a protocol must say not only what each reply looks like, but also **which messages get a reply**.

**A message that ends the server.** The client sends `hi`. Taking the last three letters of a two-letter string throws a `RuntimeException`. The server catches only `IOException`, so its single thread ends, and the server is gone for every client. A server must treat every message as possibly wrong: check the input in the protocol, and answer a bad message with an error.

### The next step

The natural next step is a general server pattern that receives **all** the decisions in the list as parameters. That is the subject of [Server design and the reactor](topic:reactor).

## Other ways for processes to communicate

Sockets are one mechanism among several. The others are listed here only as a map, so that the names are familiar.

- **On one computer:** pipes (anonymous and named), shared memory, signals, and semaphores or mutexes.
- **Also between computers:** message queues, memory-mapped files, file locking, and RPC. RPC means calling a function in another process, and it needs serialization.

## What we learned

**Why.** Processes are isolated: they share no memory. To cooperate they exchange messages, most often as a client and a server, where the server waits and the client starts. The protocol says what every message means, and also which messages get a reply.

**The network.** It is built in layers: application, transport, network, and data link. Each layer wraps the data in its own header, and every router builds a new frame around the same packet. Our programs talk to the transport layer through a socket. An IP address names a host, a port names one conversation or service on it, and four values together (the address and port of both sides) identify a conversation.

**Two kinds of connection.** TCP is a phone call: a connection, and then a reliable and ordered stream of bytes. UDP is a letter: no connection, whole datagrams, and no promise that they arrive or keep their order.

**The print server.** Over UDP, the server calls `receive` on one socket, and each call returns one whole message. Over TCP, a `ServerSocket` listens, `accept` returns a socket for each client, and the server reads bytes from that socket.

**Framing.** One read from a TCP stream is not one message. The application marks the end of each message with a delimiter, or sends its length first.

**Encoding.** Text travels as bytes. Both sides must name the same charset, in `InputStreamReader` and in `OutputStreamWriter`.

To sum up, processes talk through sockets given by the transport layer, and choose between UDP, which sends whole datagrams with no connection or guarantees, and TCP, which keeps a reliable, ordered stream of bytes over a connection.

| I need to... | Use |
| --- | --- |
| Say which computer | An IP address, or a name that DNS translates |
| Say which conversation on that computer | A port |
| Pass a frame to the next machine on the way | A MAC address, in the data link layer |
| Talk to a process on my own machine | The loopback address, `127.0.0.1` |
| Send one short message, where speed matters more than arrival | UDP: `DatagramSocket` and `DatagramPacket` |
| Be sure that every byte arrives, in order | TCP: `Socket` |
| Wait for clients over TCP | `ServerSocket`, and `accept` in a loop |
| Answer a UDP sender | The address and port inside the packet that arrived |
| Find where a TCP message ends | A delimiter, or a length prefix |
| Send text that is read correctly everywhere | The same named charset on both sides, for example UTF-8 |
| Read and write whole lines | `BufferedReader.readLine` and `PrintWriter.println` |

- **Next:** [Server design and the reactor](topic:reactor) builds a general server out of the decisions this print server made by hand.

## Practice

:::problem id=prac-net-layers title="A photo on its way through the layers" source="materials/notes/lecture-notes.pdf" kind=exercise solution_origin=derived
A phone application uploads a photo to a server in another country. A network is built in four layers:

| Layer | Its unit of data |
| --- | --- |
| Application | Message |
| Transport | Segment or datagram |
| Network | Packet |
| Data link | Frame |

:::check id=prac-net-layers-q1
The application hands the bytes of the photo to a socket. The socket is an interface given by the {{=transport|network|data link}} layer.

Choosing the route of routers between the two countries is the job of the {{=network|transport|application}} layer.

Moving bits from the phone to the nearest node is the job of the {{=data link|transport|network}} layer.

- **Application:** the program itself. It only writes to a socket and reads from it.
- **Transport:** connects two processes, and brings arriving data to the right process.
- **Network:** moves packets from router to router, and defines the IP addresses.
- **Data link:** moves bits between two neighboring nodes.
:::

:::check id=prac-net-layers-q2
The upload is cut into many packets. What does the network layer promise about them?

- [ ] Every packet arrives, but maybe in a different order
- [ ] The packets arrive in order, but some may be lost
- [x] Nothing: a packet may be lost, and packets may arrive in a different order

- **The network layer makes no promises,** about arrival or about order.
- **Reliability is added above it,** by TCP in the transport layer, or by the application itself.
:::
:::

:::problem id=dolav-ps9-hops title="One packet, two routers" source="materials/sessions/ps-09-dolav.pptx" kind=exercise solution_origin=derived
A laptop sends one packet to a server. On the way the packet passes through router 1 and then router 2.

- **An IP address** identifies a computer on the network.
- **A MAC address** identifies one network interface, and is used on a single link.
- **TTL** is a number in the packet's header that every router lowers by 1.

| Hop | Target MAC address | Target IP address | TTL |
| --- | --- | --- | --- |
| Laptop to router 1 | router 1 | the server | 64 |
| Router 1 to router 2 | ? | ? | ? |
| Router 2 to server | ? | ? | ? |

:::check id=dolav-ps9-hops-q1
On the hop from router 1 to router 2, the target MAC address belongs to {{=router 2|router 1|the server}}, the target IP address belongs to {{=the server|router 2|router 1}}, and the TTL is {{=63|64|62}}.

- **The MAC address** names the next machine on this link, so it changes at every hop.
- **The IP address** names the final target, so it stays the same all the way.
- **The TTL** was lowered once, by router 1.
:::

:::check id=dolav-ps9-hops-q2
Two routers point at each other by mistake, so a packet goes back and forth between them. What ends this?

- [ ] The server notices that the packet is late, and cancels it
- [x] The TTL reaches 0, and a router throws the packet away
- [ ] The MAC addresses run out
- [ ] Nothing, the packet goes around forever

- **Every pass through a router lowers the TTL by 1,** so it must reach 0.
- **The packet is lost.** The network layer never promised that it would arrive. If TCP is used, the sender notices that no acknowledgment came, and sends the data again.
:::
:::

:::problem id=prac-net-ports title="One port, three conversations" source="materials/notes/lecture-notes.pdf" kind=exercise solution_origin=derived
A chat server runs on the host `10.0.0.7` and listens on port 6000. Three clients are connected to it over TCP at the same time.

| Conversation | Client address | Client port | Server address | Server port |
| --- | --- | --- | --- | --- |
| 1 | `10.0.0.21` | 40001 | `10.0.0.7` | 6000 |
| 2 | `10.0.0.21` | 40002 | `10.0.0.7` | 6000 |
| 3 | `10.0.0.35` | 40001 | `10.0.0.7` | 6000 |

:::check id=prac-net-ports-q1
A segment arrives at the server. How does the transport layer know which of the three conversations it belongs to?

- [ ] By the server's port, because each conversation has its own server port
- [ ] By the client's address alone
- [x] By the client's address and the client's port together

- **The server's address and port** are the same in all three rows, so they cannot tell the rows apart.
- **The client's address alone** is the same in conversations 1 and 2.
- **All four values together** identify a conversation. The server holds a separate socket for each one.
:::

:::check id=prac-net-ports-q2
An IP address identifies {{=one host on the network|one process on a host|one message}}.

A port identifies {{=one process or service on that host|one host on the network|one router on the way}}.

A client that connects to the address `127.0.0.1` reaches {{=a process on its own machine|every computer on the network|the nearest router}}.

- **Address, then port:** the address brings the data to the right computer, and the port brings it to the right conversation there.
- **`127.0.0.1` is the loopback address,** also called `localhost`. A host uses it to send to itself.
:::
:::

:::problem id=ps9-tcp-udp title="A parking sign: TCP or UDP" source="materials/sessions/ps-09.pptx" kind=exercise solution_origin=derived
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

- [ ] UDP resends a lost reply by itself.
- [ ] UDP gives a stream, read one digit at a time.
- [x] No connection setup, and each reply arrives whole.

- **One datagram asks and one answers,** with no handshake and no framing.
- **A lost reply is fine here,** because a fresh number comes 2 seconds later.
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

:::problem id=prac-udp-readings title="A weather station that sends datagrams" source="materials/notes/lecture-notes.pdf" kind=exercise solution_origin=derived
A weather station on a roof sends the temperature to a server over UDP. It sends three datagrams, one after the other, in this order:

```text
T=21     T=22     T=23
```

The server calls `receive` in a loop, with a buffer of 64 bytes, and prints every datagram that it gets.

```java
DatagramSocket socket = new DatagramSocket(9200);
while (true) {
    byte[] buf = new byte[64];
    DatagramPacket packet = new DatagramPacket(buf, buf.length);
    socket.receive(packet);
    System.out.println(new String(buf, 0, packet.getLength()));
}
```

:::check id=prac-udp-readings-q1
Which output can the server **never** print?

- [ ] `T=21`, then `T=23`, and nothing more
- [ ] `T=23`, then `T=21`, then `T=22`
- [x] `T=2`, then `1`, then `T=22`, then `T=23`
- [ ] Nothing at all

- **A datagram may be lost,** so any of the three may be missing, and even all of them.
- **Datagrams may arrive out of order,** so `T=23` may come first.
- **A datagram is never split and never merged.** It arrives whole or not at all, so `T=21` cannot arrive as two pieces.
:::

:::check id=prac-udp-readings-q2
The server wants to send `ok` back to the station after each reading. UDP has no connection. Where does the server find the address and the port to send to?

- [ ] In the `DatagramSocket`, which remembers the last client that connected
- [x] In the packet that it received, which carries the sender's address and port
- [ ] Nowhere: a UDP server cannot answer

- **Every datagram carries its sender's address and port,** like the return address on an envelope.
- **The server builds a new packet** with that address and port, and sends it from its own socket.
- **If the answer is lost, UDP does not send it again.** A station that needs the answer must notice that it is missing, and send its reading again.
:::
:::

:::problem id=prac-tcp-accept-loop title="A lunch-order server with one thread" source="materials/notes/lecture-notes.pdf" kind=exercise solution_origin=derived
A cafeteria runs a TCP server that takes lunch orders. A client connects, sends lines of text, and finishes with the line `done`. The server has a single thread.

```java
ServerSocket server = new ServerSocket(8300);
while (true) {
    Socket client = server.accept();                       // (1)
    BufferedReader in = new BufferedReader(
        new InputStreamReader(client.getInputStream(), "UTF-8"));
    String line;
    while (!(line = in.readLine()).equals("done"))         // (2)
        System.out.println("order: " + line);
    client.close();
}
```

Dana connects and sends `soup`. She has not sent `done` yet. The server is now blocked in line (2), and waits for Dana's next line. At this moment Omar connects and sends `salad` and `done`.

:::check id=prac-tcp-accept-loop-q1
What happens to Omar's order?

- [ ] It is printed at once, because the server socket reads from every client
- [ ] His connection is refused, because the server is busy
- [x] His connection waits in a queue, and his order is printed only after Dana sends `done`
- [ ] His lines are mixed into Dana's order

- **The operating system completes Omar's connection,** and keeps it in a queue of connections that wait for `accept`.
- **The only thread is blocked in line (2),** reading from Dana's socket. Nobody calls `accept`.
- **After Dana sends `done`,** the loop returns to line (1), `accept` returns Omar's socket, and his lines are read.
- **Each client has its own socket,** so lines of two clients never mix.
:::

:::check id=prac-tcp-accept-loop-q2
The call in line (1) returns {{=a new socket for one client|the server socket itself|the first line that the client sent}}.

When no client is trying to connect, the call in line (1) {{=blocks until a client connects|returns null at once|throws an exception at once}}.

A server like this one, which finishes with one client before it accepts the next, is called {{=an iterative server|a peer-to-peer server|a broadcast server}}.

- **The `ServerSocket` only listens** for new connections. No orders pass through it.
- **`accept` blocks** until a client connects, and returns a socket for the conversation with that client.
- **One thread, one client at a time:** a single-threaded, or iterative, server.
:::
:::

:::problem id=prac-tcp-framing title="Two orders in one read" source="materials/notes/lecture-notes.pdf" kind=exercise solution_origin=derived
A client of a coffee shop opens one TCP connection and writes two orders on it, each followed by a newline:

```java
out.write("tea\n".getBytes());
out.write("cake\n".getBytes());
```

The server assumes that every read gives one order:

```java
byte[] buf = new byte[256];
int n = in.read(buf);                          // n = how many bytes were read
System.out.println("order: " + new String(buf, 0, n));
```

:::check id=prac-tcp-framing-q1
What can the first `in.read(buf)` on the server return?

- [ ] Always `tea\n`, because each `write` arrives as one unit
- [ ] Always `tea\ncake\n`, because TCP waits for all the data
- [x] `te`, or `tea\n`, or `tea\nca`, or all nine bytes: it depends on what has arrived so far
- [ ] Possibly `cake\n` first, because the order of the bytes is not kept

- **TCP delivers a stream of bytes.** It keeps their order, and it does not keep the boundaries of the writes.
- **A read returns what is in the receive buffer at that moment.** That may be half an order, or both orders together.
- **The order of the bytes is always kept,** so `cake` can never come before `tea`.
:::

:::check id=prac-tcp-framing-q2
Which change makes the server print each order correctly, in every run?

- [ ] Use a buffer of exactly 4 bytes, the length of `tea\n`
- [ ] Wait one second before each read, so that all the bytes arrive
- [x] Collect bytes until a newline, and treat what was collected as one order
- [ ] Ask the client to open the connection again for the second order, and keep one read per connection

- **The newline is a delimiter:** it marks the end of each order inside the data itself.
- **A fixed buffer size does not help,** because orders have different lengths, and a read may still return fewer bytes.
- **Waiting does not help,** because no waiting time is guaranteed to be enough, and two orders may then arrive together.
- **A new connection for each order does not help either:** one read may still return only a part of the order.
:::
:::

:::problem id=prac-length-prefix title="A length in front of every message" source="materials/notes/lecture-notes.pdf" kind=exercise solution_origin=derived
A sensor and a server talk over TCP. They agreed on this framing: every message starts with **one byte that holds its length**, and then come exactly that many bytes of the message.

The sensor sent two messages. These are the bytes on the stream, in order. A number stands for a length byte.

```text
3 c a t 2 h i
```

:::check id=prac-length-prefix-q1
The first message is {{=cat|3cat|cat2}}, and the second message is {{=hi|2hi|cathi}}.

The server read the length byte 3. Its next read returned only the two bytes `ca`. The server should now {{=keep reading until it has 3 bytes|treat ca as the whole message|close the connection}}.

- **The length byte is not part of the message.** It only says how many bytes follow.
- **A read may return fewer bytes than the message has.** The receiver keeps what it got, and reads again until the count is complete.
- **After 3 bytes, the next byte is a length again:** 2, and then `hi`.
:::

:::check id=prac-length-prefix-q2
The sensor's messages are free text, and some of them contain line breaks. Why is a length prefix a better choice here than a newline delimiter?

- [ ] A length prefix makes TCP deliver each message in one read
- [x] With a newline delimiter, a line break inside a message would look like the end of the message
- [ ] A newline is encoded differently in every charset, so it cannot be a delimiter

- **A delimiter may not appear inside a message.** A message with a line break would be cut in two.
- **A length prefix allows any byte inside the message.** Its price is that the sender must know the length before it starts to send.
- **TCP stays a stream either way.** No framing changes how many bytes a read returns.
- **The newline has a value under 128,** and those values are the same in all encodings.
:::
:::

:::problem id=prac-encoding-bytes title="Counting bytes, not letters" source="materials/notes/lecture-notes.pdf" kind=exercise solution_origin=derived
A client sends the text `Aא` and then a newline to a server, encoded in UTF-8. This table shows the bytes of each character, in hexadecimal.

| Character | Bytes in UTF-8 |
| --- | --- |
| `A` | `41` |
| א | `D7 90` |
| newline | `0A` |

:::check id=prac-encoding-bytes-q1
The client sends {{=4|3|6}} bytes in total.

The server decodes these bytes with a different charset, one that uses one byte for every character. The character that is certainly still read correctly, together with the newline, is {{=A|א|none of them}}.

- **Three characters, four bytes:** `41`, then `D7 90`, then `0A`.
- **Values 0 to 127 are the same in all encodings.** `A` (`41`) and the newline (`0A`) are in that range.
- **`D7` and `90` are above 127,** so another charset reads them as other characters.
:::

:::check id=prac-encoding-bytes-q2
The server uses the newline as the delimiter that ends a message. The client and the server use different charsets by mistake. What happens to the framing?

- [ ] It breaks: the server never finds the end of the message
- [x] It still works: the server finds the end of the message, but some characters in it are wrong
- [ ] It still works, and all the characters are correct too

- **The newline byte `0A` means a newline in every encoding,** so the server still finds where the message ends.
- **Framing and encoding are two separate decisions.** Here the first one succeeds and the second one fails.
:::
:::

:::problem id=dolav-ps9-utf8-stream title="How many characters arrived" source="materials/sessions/ps-09-dolav.pptx" kind=exercise solution_origin=derived
A phone sends a short text in UTF-8. These are the bytes that arrive, in hexadecimal:

`42 D7 91 E2 82 AA`

In UTF-8, the first byte of a character says how many bytes the character has:

| First byte | Bytes in the character |
| --- | --- |
| below `80` | 1 |
| `D7` | 2 |
| `E2` | 3 |

:::check id=dolav-ps9-utf8-stream-q1
How many characters did the phone send?

- [ ] 6, one for each byte
- [x] 3
- [ ] 2
- [ ] 4

- **`42`** is below `80`, so it is a whole character, `B`.
- **`D7 91`** is one character of two bytes, the letter ב.
- **`E2 82 AA`** is one character of three bytes, the sign ₪.
:::

:::check id=dolav-ps9-utf8-stream-q2
The server's first read returns only `42 D7`. The program decodes those two bytes at once, and decodes the rest when it arrives. What happens to the letter ב?

- [ ] It is correct, because TCP delivers every byte in order
- [x] It is lost, because its two bytes were decoded separately
- [ ] It is correct, because UTF-8 repairs a character that was split

- **`D7` alone is half a letter,** and so is `91` alone. Decoded separately, each becomes a wrong sign.
- **TCP did its job.** All the bytes arrived, in order. It never promised where one read ends.
- **The fix:** collect the bytes of the whole message, and only then decode them.
:::
:::

:::problem id=ps9-encoding title="Encoding at the two ends" source="materials/sessions/ps-09.pptx" kind=exercise solution_origin=derived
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

- [ ] The letter א, because TCP delivered both bytes.
- [x] Wrong characters, because the bytes are decoded differently.
- [ ] An empty string, because unknown bytes are dropped.
- [ ] Nothing, because the newline is never recognized.

- **The bytes arrive intact,** but the client reads them with another charset.
- **The newline is the same in all encodings,** so the line still ends.
:::

:::check id=ps9-encoding-q2
Which change fixes the client on every machine?

- [ ] Name UTF-8 when creating the client's `BufferedReader`.
- [x] Name UTF-8 when creating the client's `InputStreamReader`.
- [ ] Remove the charset from the server too.

- **The charset belongs to the class that turns bytes into characters.** `BufferedReader` already works with characters, and only adds `readLine`.
- **Both sides must name the same charset,** or they match only by luck.
:::

:::

:::problem id=prac-server-protocol title="Taking the protocol out of the loop" source="materials/notes/lecture-notes.pdf" kind=exercise solution_origin=derived
A TCP server reads lines from a client. Its loop does not know what the lines mean. It asks an object of type `ServerProtocol`.

```java
interface ServerProtocol {
    String processMessage(String msg);   // the answer, or null
    boolean isEnd(String msg);           // does this message end the conversation?
}

class ShoutProtocol implements ServerProtocol {
    public String processMessage(String msg) { return msg.toUpperCase(); }
    public boolean isEnd(String msg) { return msg.equals("bye"); }
}
```

The loop of the server, where `in` is a `BufferedReader` and `out` is a `PrintWriter` on the client's socket:

```java
ServerProtocol protocol = new ShoutProtocol();
String msg;
while ((msg = in.readLine()) != null) {
    String answer = protocol.processMessage(msg);
    if (answer != null) out.println(answer);
    if (protocol.isEnd(msg)) break;
}
```

:::check id=prac-server-protocol-q1
A client sends the lines `hi`, then `bye`, then `again`. What does the server send back?

- [ ] `HI`, and nothing more
- [x] `HI`, then `BYE`, and nothing more
- [ ] `HI`, then `BYE`, then `AGAIN`

- **`hi`:** the answer `HI` is sent. `isEnd("hi")` is false, so the loop continues.
- **`bye`:** the answer `BYE` is sent first. Then `isEnd("bye")` is true, and the loop ends.
- **`again`** is never read, because the loop has ended.
:::

:::check id=prac-server-protocol-q2
The team wants a second server that answers each line with its length, and ends the conversation on the line `quit`. What has to change?

- [ ] The loop, because it reads the lines
- [x] Only the object that implements `ServerProtocol`: a new class with other `processMessage` and `isEnd`
- [ ] Both the loop and the interface

- **The loop only communicates:** it reads a line, asks the protocol, sends the answer, and asks whether to stop.
- **The meaning of the messages lives in the protocol object:** how to react to a message, and when the conversation ends.
- **So one loop can serve many servers,** each with its own class that implements `ServerProtocol`.
:::
:::

:::problem id=dolav-ps9-silent-reply title="A ping with no answer" source="materials/sessions/ps-09-dolav.pptx" kind=exercise solution_origin=derived
A client and a server talk over TCP, one line at a time. `readLine` blocks until a whole line arrives, or returns `null` when the other side closed the connection.

The client's loop:

```java
while ((msg = user.readLine()) != null) {
    out.println(msg);                       // send one line
    System.out.println(in.readLine());      // wait for one line back
}
```

The server has one thread. This is its loop, and the method that decides on the answer:

```java
while ((msg = in.readLine()) != null) {
    String answer = answerTo(msg);
    if (answer != null) out.println(answer);
}

String answerTo(String msg) {
    if (msg.equals("ping")) return null;    // no answer
    return msg.substring(0, 3);             // the first three letters
}
```

:::check id=dolav-ps9-silent-reply-q1
The user types `ping`. What happens?

- [ ] The client prints `null` and goes on
- [ ] The server closes the connection
- [x] Both sides wait for each other forever
- [ ] The client sends `ping` again

- **The server sends nothing,** and goes back to waiting for the next line.
- **The client is waiting for an answer,** so it does not send a next line.
- **`readLine` returns `null` only when the connection is closed,** and nobody closed it.
- **The fix is in the agreement between the two sides:** either every message gets an answer, or the client knows which ones do not.
:::

:::check id=dolav-ps9-silent-reply-q2
Another user types `hi`. For a string of two letters, `substring(0, 3)` throws a `RuntimeException`. The server catches only `IOException`. What is the result?

- [ ] Only this message is skipped
- [ ] The client gets the text of the exception
- [x] The server's only thread ends, so no client is served any more

- **Nothing catches the exception,** so it leaves the loop and ends the thread.
- **One bad message from one client stopped the service for everyone.**
- **The fix:** check the message before using it, and answer a bad one with an error.
:::
:::
