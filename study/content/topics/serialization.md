---
id: serialization
title: The command-invocation server
blurb: "Serialization, and a server that runs commands its clients send as Java objects."
sources:
  - "materials/notes/lecture-notes.docx.pdf"
  - "materials/lectures/Chapter 12 - Serialization.pptx"
---

The protocols so far were defined in detail, byte by byte. This chapter builds a server whose protocol has only one kind of message: a Java object that is a command, which the server runs on its data. To send such objects, they are turned into bytes, which is called serialization.

- **Motivation:** why a server would run commands its clients send it.
- **Serialization:** how Java turns an object into bytes and back, and which fields it leaves out.
- **The command-invocation server:** the command interface, the protocol, the object encoder-decoder, and a news-feed example, with the server and a client.

## Motivation

- **The protocols so far were defined in detail, byte by byte.** Every protocol needed its own encoder-decoder (`MessageEncoderDecoder`) and its own "processor" (`MessagingProtocol`). That is complicated and tiring, as you will see in the assignment.
- **The idea:** let a client send the server a Java object that represents the request, together with its implementation in Java. The server's replies are objects too.
- **More broadly:** the server holds some data structure, and does not define a fixed set of commands. The client sends its own command, the server runs it on the data, and returns the result.
  - **For example:** a server holds a data structure with all the operations on the stock market. A client can formulate a command that runs its own algorithm on that data (to decide which shares are worth buying), and send it to the server.
  - **In our implementation,** for reasons of security, a client will not be allowed to send commands (that is, Java classes) that the server does not know.

So define the pattern of a **command-invocation server**: a server whose protocol includes only one kind of message, receiving a "command" from the client, running it on its data, and returning the returned value to the client.

- **The client sends an object in Java,** with no need to encode it into an array of bytes according to the type of the command. The server needs no parsing of the message's structure, but simply runs the command by calling an agreed method.
- **The client can send any command** that works on the data structure kept by the server.

## Serialization in Java

A command and its result must travel over the network, so they must be turned into bytes and back.

:::definition id=def-serialization title="Serialization" source="materials/lectures/Chapter 12 - Serialization.pptx"
Serialization is the representation of an object as a sequence of bytes.

- **What the bytes record:** the object's type, the shape of its fields, and the values of those fields.
- **Deserialization:** this is the reverse step, which builds an object back from the bytes.
- **Which fields survive:** both primitive fields and fields that refer to other objects are preserved.
- **Where the bytes go:** they can be written to a file or sent through a socket, so they can move between machines and between JVMs.
- **Between Java versions:** the bytes can also move between versions of Java. Compiled class files can move only to newer versions.
- **What is not preserved:** the identity of the original heap object. Reading creates a new object with the same field values.
:::

`Serializable` is a marker interface, which means it declares no methods at all.

- **Its only job:** it is a flag that says the class agrees to be serialized.
- **What happens without it:** `ObjectOutputStream` refuses to write an object whose class does not implement `Serializable`, and throws `NotSerializableException`.

:::check id=chk-marker
Why does `class Pet` without `implements Serializable` fail in `writeObject`?

- [ ] Because `Pet` has no `writeObject` method of its own
- [x] Because `Serializable` is the marker interface the stream checks, and it declares no methods
- [ ] Because `final` classes cannot be serialized

`Serializable` is a marker interface. It has no methods, and the stream refuses any object whose class does not implement it.
:::

The class only has to declare `implements Serializable`.

```java
public final class Pet implements Serializable {
    public enum Type { DOG, CAT }
    public final String name;
    public final Type type;
    public final int age;

    public Pet(String name, Type type, int age) {
        this.name = name;
        this.type = type;
        this.age = age;
    }
}
```

**Writing:** `writeObject` turns the object into bytes and writes them to the file.

```java
Pet pet = new Pet(name, type, age);
try (var out = new ObjectOutputStream(Files.newOutputStream(path))) {
    out.writeObject(pet);
}
```

**Reading:** `readObject` builds a new `Pet` from those bytes. It returns `Object`, so the result is cast back to `Pet`.

```java
try (var in = new ObjectInputStream(Files.newInputStream(path))) {
    Pet copy = (Pet) in.readObject();
}
```

- **The streams:** `ObjectOutputStream` and `ObjectInputStream` are standard-library classes. They wrap an ordinary byte stream, and they know how to take an object apart and build it again.
- **A new object:** `readObject` allocates a brand-new `Pet` and fills its fields from the bytes. So `copy == pet` is false, but `copy.name.equals(pet.name)` is true.
- **Other mechanisms:** there are also serialization mechanisms outside the standard library.

![writeObject saves name and age and skips the hash, which is transient. readObject builds another Pet whose hash starts as null](../../web/public/figures/serialize-object.svg)

### Omitted fields

Some fields are never written to the stream.

- **Static fields:** they belong to the class rather than to any one object, so the stream leaves them out.
- **`transient` fields:** the keyword `transient` tells the stream to skip the field. A cached hash code is the usual example.

```java
private transient Integer hash;
@Override public int hashCode() {
    if (hash == null) hash = Objects.hash(name, type, age);
    return hash;
}
```

- **After the read:** a skipped field holds the default value of its type, which is `null`, `0`, or `false`. Here `hash` is `null`, so the next call to `hashCode` computes it again.
- **When to use `transient`:** mark a field `transient` when its value has no meaning in another JVM, such as a cache, a thread, or a socket.

:::problem id=worked-transient-hash title="A transient field" source="materials/lectures/Chapter 12 - Serialization.pptx" kind=worked solution_origin=source
`pet` was serialized after `hashCode` had already filled the cache. In the object that `readObject` returns, what does `hash` contain, and what does `name` contain?

```java
public final class Pet implements Serializable {
    public final String name = "A";
    private transient Integer hash;
}
```

:::solution
- **`name`:** it is `"A"`, because an ordinary field is part of the stream.
- **`hash`:** it is `null`, because a `transient` field is not written, so the new object gets the default value.
- **The first `hashCode` call on the copy:** it finds `null` and computes the cache again.
- **Identity:** the copy and the original are two different objects.
:::
:::

:::trap
If a field refers to an object whose class is not `Serializable`, such as a `Thread`, the whole `writeObject` call fails with `NotSerializableException`, even if you never meant to send that field.

- **The fix:** mark that field `transient` so it stays out of the stream, and set it again yourself after the read.
- **The rule of thumb:** everything reachable from a serializable object should itself be serializable, or be marked `transient`.
:::

### serialVersionUID

Changing a class that is already `Serializable` creates a compatibility problem: you wrote a file, then changed the class, and now you try to read the old file.

- **`serialVersionUID`:** this is a version number you assign to the class, so the JVM can tell whether the stream and the class match. It is a field: `private static final long serialVersionUID = 1L;`.
- **The basic rule:** the new class can read an old stream only when every change since then is on the compatible list.
- **Adding a field is compatible:** the new field is filled with its default value, which is `null`, `0`, or `false`.
- **Other compatible changes:** changing a field between `public`, `protected`, and `private`, adding a `static` or `transient` field, and reordering fields.
- **Incompatible changes:** removing a field that is not `transient`, changing a field's type, and changing the class hierarchy.
- **A mismatched `serialVersionUID`:** the read fails, even if the fields themselves would have matched.

:::trap
- **The risk of leaving it out:** if you do not declare `serialVersionUID`, Java computes one from the class. Even a harmless-looking edit changes that number, and old files stop loading.
- **The fix:** declare an explicit `serialVersionUID` on every class that is part of a file format or a protocol.
:::

## Building the command-invocation server

### 1. A command

A command is an object that knows how to run itself on the server's data.

```java
public interface Command<T> extends Serializable {
    Serializable execute(T data);
}
```

- **`T`** is the type of the data the server holds.
- **The command, and what it returns, are `Serializable`,** because both travel over the network.

### 2. The protocol

The server's protocol has one rule: run the command on the data, and send back the result.

```java
public class RemoteCommandInvocationProtocol<T> implements MessagingProtocol<Serializable> {
    private T data;

    public RemoteCommandInvocationProtocol(T data) { this.data = data; }

    public Serializable process(Serializable msg) {
        return ((Command<T>) msg).execute(data);
    }

    public boolean shouldTerminate() { return false; }
}
```

No parsing, no list of message types: the client's object brings its own behavior.

### 3. The encoder-decoder

Java already turns a `Serializable` object into bytes (`writeObject`) and back (`readObject`). What is left is framing: where does one object end in the byte stream? The answer here is a **length prefix**.

**The message format:**

| Bytes | Content |
| --- | --- |
| first 4 | the length *n* of the object's bytes |
| next *n* | the object, as written by `writeObject` |

**`encode`** writes the object, then puts its length in front.

```java
public byte[] encode(Serializable message) {
    ByteArrayOutputStream bytes = new ByteArrayOutputStream();
    bytes.write(new byte[4]);                      // room for the length
    ObjectOutputStream out = new ObjectOutputStream(bytes);
    out.writeObject(message);
    out.flush();
    byte[] result = bytes.toByteArray();
    intToBytes(result.length - 4, result);         // fill in the length
    return result;
}
```

**`decodeNextByte`** first collects 4 bytes of length, then exactly that many bytes of object.

```java
public Serializable decodeNextByte(byte nextByte) {
    if (lengthBytes.size() < 4) {                  // still reading the length
        lengthBytes.add(nextByte);
        if (lengthBytes.size() == 4)
            objectLength = bytesToInt(lengthBytes);
        return null;
    }
    objectBytes.add(nextByte);                     // reading the object
    if (objectBytes.size() < objectLength)
        return null;
    Serializable result = readObjectFrom(objectBytes);
    lengthBytes.clear();
    objectBytes.clear();
    return result;
}
```

**The length as 4 bytes.** An `int` is split into its four bytes, most significant first, and put back together on the other side.

```java
static void intToBytes(int i, byte[] b) {
    b[0] = (byte) (i >> 24);
    b[1] = (byte) (i >> 16);
    b[2] = (byte) (i >> 8);
    b[3] = (byte) i;
}

static int bytesToInt(byte[] b) {
    return ((b[0] & 0xff) << 24) | ((b[1] & 0xff) << 16)
         | ((b[2] & 0xff) << 8)  |  (b[3] & 0xff);
}
```

`& 0xff` matters: a Java `byte` is signed, so a byte such as `0x80` would turn into a negative `int` without it.

:::check id=chk-object-frame
The `ObjectEncoderDecoder` has received four bytes that encode 120, and then 119 more bytes. What does the next call to `decodeNextByte` return?

- [ ] `null`, because the length bytes are read again for every byte
- [x] the decoded `Serializable` object, because that byte is the 120th byte of the object
- [ ] an exception, because 120 bytes is too many for one object

- **The first four bytes** are the length prefix, so `objectLength` is 120.
- **After 119 object bytes,** one more completes the object, so `readObject` runs on all 120 bytes and the result is returned.
- **Both lists are then cleared,** so the next byte starts the length prefix of the next message.
:::

**What if the server does not know the command's class?**

- **The read fails:** `readObject` throws `ClassNotFoundException`, because the class is not on the server's class path.
- **So a client can send only commands the server already knows.** That is also the safe choice: letting clients run arbitrary code on the server is dangerous.
- **Supporting unknown commands would need much more:** sending the class's code along with the object, loading it with a `ClassLoader`, sending every class it depends on, and a security component that limits what such code may do.

### 4. An example: a news feed

The data the server holds: news items, by category.

```java
public interface NewsFeed {
    void publish(String category, String news);
    List<String> fetch(String category);
}
```

```java
public class NewsFeedImpl implements NewsFeed {
    private ConcurrentHashMap<String, ConcurrentLinkedQueue<String>> byCategory =
        new ConcurrentHashMap<>();

    public void publish(String category, String news) {
        byCategory.computeIfAbsent(category, k -> new ConcurrentLinkedQueue<>()).add(news);
    }

    public List<String> fetch(String category) {
        Queue<String> q = byCategory.get(category);
        return q == null ? new ArrayList<>() : new ArrayList<>(q);   // a serializable copy
    }
}
```

- **The collections are concurrent** because the reactor's workers run several commands on this one object at once.
- **`fetch` returns a copy,** an `ArrayList`, which is `Serializable` and safe to send.

**The commands** are tiny classes:

```java
public class PublishNewsCommand implements Command<NewsFeed> {
    private String category, news;
    ...
    public Serializable execute(NewsFeed feed) {
        feed.publish(category, news);
        return "OK";
    }
}

public class FetchNewsCommand implements Command<NewsFeed> {
    private String category;
    ...
    public Serializable execute(NewsFeed feed) {
        return feed.fetch(category);
    }
}
```

**The server** is the reactor, with this protocol and this encoder-decoder:

```java
NewsFeed feed = new NewsFeedImpl();      // one object, shared by all clients
new Reactor(7777,
            () -> new RemoteCommandInvocationProtocol<>(feed),
            () -> new ObjectEncoderDecoder(),
            20).serve();
```

**A client** sends commands and reads the replies. A small helper class, `RCIClient`, wraps a socket with the same encoder-decoder: `send(cmd)` writes `encdec.encode(cmd)`, and `receive()` feeds bytes to `decodeNextByte` until an object comes out.

```java
RCIClient c = new RCIClient("132.4.5.6", 7777);

c.send(new PublishNewsCommand("jobs", "System Programmer, knowledge in C++."));
c.receive();                                   // "OK"

c.send(new FetchNewsCommand("jobs"));
List<String> news = (List<String>) c.receive();
```

The full code is in the course's class material.

**What exams ask.** Past exams give a data interface and ask for the command classes, the server's `main`, or a client's `main`.

- **A command's arguments are its fields.** The constructor sets them on the client, and they travel with the object.
- **Nothing to return:** `execute` must still return a `Serializable`. Return `null`, or a short reply such as `"OK"`.
- **One shared data object:** create it once, before the server, and pass the same object to every protocol. It must be safe for concurrent use.
- **Another server:** the same two factories fit the course's other servers, such as thread-per-client. Only the `new Reactor(...)` line changes.

## Practice

:::problem id=prac-ser-fields title="What survives the trip" source="materials/lectures/Chapter 12 - Serialization.pptx" kind=exercise solution_origin=derived
- A `Player` is written with `writeObject`.
- `readObject` then builds `copy` from those bytes.
- Before the write, the program ran `Player p = new Player("Noa", 80);`, `p.cachedRank = 3;`, and `Player.total = 7;`.

The class:

```java
public class Player implements Serializable {
    public static int total = 0;
    public String name;
    public int score;
    public transient Integer cachedRank;

    public Player(String name, int score) {
        this.name = name;
        this.score = score;
    }
}
```

:::check id=prac-ser-fields-q1
Which of these are true of `copy`?

- [ ] `copy == p` is true
- [x] `copy.name.equals(p.name)` is true
- [x] `copy.score` is 80
- [ ] `copy.cachedRank` is 3

- **`copy == p` is false:** `readObject` builds a brand-new object, so the identity of the original is not preserved.
- **`name` and `score` survive:** ordinary fields are part of the stream, so the new object has the same values.
- **`cachedRank` does not:** the keyword `transient` tells the stream to skip that field.
:::

:::check id=prac-ser-fields-q2
The file moves to a different JVM, where `Player.total` is still 0, and that JVM reads the file. What is `Player.total` there after the read?

- [x] 0
- [ ] 7
- [ ] The read fails, because the two values of `total` do not match

- **Why 0:** a `static` field belongs to the class, not to any one object, so the stream leaves it out. The read has nothing to put into it.
- **Why not 7:** the value 7 was never written to the file.
- **Why the read does not fail:** `total` is not in the stream, so there is nothing to compare.
:::

:::check id=prac-ser-fields-q3
In `copy`, `cachedRank` is {{=null|0|3}}. If it were declared `transient int` instead, it would be {{=0|null|3}}.

- A `transient` field isn't written, so the new object gets its type's default.
- `Integer` is a reference: default `null`.
- `int`: default 0.
:::
:::

:::problem id=prac-ser-thread-field title="A field that breaks the write" source="materials/lectures/Chapter 12 - Serialization.pptx" kind=exercise solution_origin=derived
`Session` implements `Serializable`, and one of its fields holds a `Thread`.

```java
public class Session implements Serializable {
    public String user;
    public Thread worker;

    public Session(String user, Thread worker) {
        this.user = user;
        this.worker = worker;
    }
}
```

:::check id=prac-ser-thread-field-q1
The program calls `out.writeObject(new Session("Noa", new Thread()))`. What happens?

- [x] `writeObject` throws, because the `Thread` class is not `Serializable`
- [ ] It works, because `Session` implements `Serializable`
- [ ] It works, and the stream silently skips `worker`
- [ ] The compiler rejects the class `Session`

- **Why it throws:** everything reachable from a serializable object must itself be serializable, or be marked `transient`. `worker` refers to a `Thread`, which is neither.
- **Why `implements Serializable` on `Session` is not enough:** it speaks only for `Session`, not for the objects its fields refer to.
- **Why it does not skip the field:** the stream skips only `static` and `transient` fields. `worker` is neither.
- **Why the compiler accepts it:** the failure comes when `writeObject` runs.
:::

:::check id=prac-ser-thread-field-q2
You still want to send `user`. Which change fixes the write?

- [x] Mark `worker` as `transient`, and set it again yourself after the read
- [ ] Add a `serialVersionUID` to `Session`
- [ ] Make `worker` `private`
- [ ] Wrap the call to `writeObject` in a `try` and `catch`

- **The fix:** a `transient` field stays out of the stream, and a thread has no meaning in another JVM anyway.
- **`serialVersionUID`:** it is a version number. It does not change which fields are written.
- **`private`:** access rules do not matter to the stream, so a `private` field is still written.
- **`try` and `catch`:** you would catch the failure, but the session would still not be written.
:::

:::check id=prac-ser-thread-field-q3
`worker` is now declared `public transient Thread worker;`, and `new Session("Noa", new Thread())` is written and read back. In the object that `readObject` returns, `user` is {{=Noa|null|empty}} and `worker` is {{=null|the same thread|a new thread}}.

- `user`: ordinary field, so it's in the stream.
- `worker`: `transient`, so not written. The new object gets the default.
- If the object needs a thread, your code must set one after the read.
:::
:::

:::problem id=prac-ser-version title="Reading an old file" source="materials/lectures/Chapter 12 - Serialization.pptx" kind=exercise solution_origin=derived
A file was written with this version of the class, holding one player named `Noa` with score 80. Now you change the class and try to read that old file.

```java
public class Player implements Serializable {
    private static final long serialVersionUID = 1L;
    public String name;
    public int score;
}
```

:::check id=prac-ser-version-q1
After which of these single changes can the new class still read the old file?

- [x] Add a field `public int level;`
- [x] Swap the order of `name` and `score`
- [x] Change `score` from `public` to `private`
- [ ] Change `score` from `int` to `String`
- [ ] Change `serialVersionUID` to `2L`

- **Compatible:** adding a field, reordering fields, and changing a field between `public`, `protected`, and `private` are all on the compatible list.
- **Changing a field's type:** this is on the incompatible list, because the bytes in the file hold an `int`.
- **Changing `serialVersionUID`:** a mismatch makes the read fail, even if the fields themselves would have matched.
:::

:::check id=prac-ser-version-q2
You add `public int level;` and `public String nickname;`, then read the old file. In the new object, `level` is {{=0|80|-1}} and `nickname` is {{=null|Noa|empty}}.

- The old file has no values for the new fields, so each gets its default: 0 for `int`, `null` for a reference.
- The `score` and `name` values in the file stay with their own fields.
:::

:::check id=prac-ser-version-q3
Another class declares no `serialVersionUID`:

```java
public class Badge implements Serializable {
    public String title;
}
```

You write a `Badge` to a file. Then you add one small method, `public String shout() { return title.toUpperCase(); }`, and the old file no longer loads. Why?

- [x] Java computed the version number from the class, and the edit changed that number
- [ ] The bytes hold the code of every method, and the file has no code for the new one
- [ ] Adding a method changes the order of the fields
- [ ] A class with methods cannot be serialized

- **The reason:** without a declared `serialVersionUID`, Java computes one from the class. Even a harmless-looking edit changes it, so the stream and the class no longer match.
- **The fix:** declare an explicit `serialVersionUID` on every class that is part of a file format or a protocol.
- **Why not the method code:** the bytes record the object's type, the shape of its fields, and the values of those fields.
- **Why not the field order:** a new method does not touch the fields.
- **Why not "cannot be serialized":** classes with methods are serialized all the time. Only the fields are written.
:::
:::

:::problem id=prac-ser-frame title="Framing sensor readings" source="materials/notes/lecture-notes.docx.pdf" kind=exercise solution_origin=derived
- A weather station sends `Reading` objects to a server over one socket.
- `ReadingFramer` puts a **four-byte length** in front of each object, most significant byte first.
- `encode` builds one frame: the 4 length bytes, then the object's bytes.
- `decodeNextByte` is called once for every byte that arrives. It returns `null` until a whole object is in.

```java
public class Reading implements Serializable {
    public String station;
    public double celsius;
}

public class ReadingFramer {
    private final byte[] lengthBytes = new byte[4];
    private int lengthCount = 0;                   // length bytes so far
    private byte[] body = null;                    // the object's bytes
    private int bodyCount = 0;                     // object bytes so far

    public byte[] encode(Reading r) throws IOException {
        ByteArrayOutputStream bytes = new ByteArrayOutputStream();
        ObjectOutputStream out = new ObjectOutputStream(bytes);
        out.writeObject(r);
        out.flush();
        byte[] object = bytes.toByteArray();
        byte[] frame = new byte[4 + object.length];
        frame[0] = (byte) (object.length >> 24);
        frame[1] = (byte) (object.length >> 16);
        frame[2] = (byte) (object.length >> 8);
        frame[3] = (byte) object.length;
        System.arraycopy(object, 0, frame, 4, object.length);
        return frame;
    }

    public Reading decodeNextByte(byte next) throws IOException, ClassNotFoundException {
        if (lengthCount < 4) {                     // still reading the length
            lengthBytes[lengthCount++] = next;
            if (lengthCount == 4)
                body = new byte[bytesToInt(lengthBytes)];
            return null;
        }
        body[bodyCount++] = next;                  // reading the object
        if (bodyCount < body.length)
            return null;
        ObjectInputStream in = new ObjectInputStream(new ByteArrayInputStream(body));
        Reading result = (Reading) in.readObject();
        lengthCount = 0;
        bodyCount = 0;
        return result;
    }

    private static int bytesToInt(byte[] b) {
        return ((b[0] & 0xff) << 24) | ((b[1] & 0xff) << 16)
             | ((b[2] & 0xff) << 8)  |  (b[3] & 0xff);
    }
}
```

:::check id=prac-ser-frame-q1
The first four bytes that reach `decodeNextByte` are `00 00 01 2C` in hexadecimal. How long is the array `body` that the fourth call allocates?

- [ ] 45
- [ ] 256
- [x] 300
- [ ] 738263040

- **Why 300:** the byte `01` is shifted left by 8, which gives 256. The byte `2C` is 44, and 256 + 44 = 300.
- **Why not 45:** that adds the bytes as plain numbers, 1 + 44. Each byte has its own weight.
- **Why not 256:** that drops the last byte.
- **Why not 738263040:** that reads the bytes in reverse order, with the least significant byte first.
:::

:::check id=prac-ser-frame-q2
Two frames arrive one right after the other. The object in the first frame is 3 bytes long, and the object in the second frame is 2 bytes long.

The 13 bytes are fed to `decodeNextByte` one at a time, and the calls are numbered from 1. Which calls return a `Reading`?

- [ ] Calls 3 and 5
- [ ] Calls 7 and 9
- [x] Calls 7 and 13
- [ ] Only call 13

- **The first frame:** calls 1 to 4 collect the length, and calls 5 and 6 collect object bytes. Call 7 brings the third object byte, so it returns the first `Reading`.
- **The reset:** before it returns, call 7 sets `lengthCount` and `bodyCount` back to 0. So call 8 starts a new length.
- **The second frame:** calls 8 to 11 collect the length, call 12 the first object byte, and call 13 returns the second `Reading`.
- **Why not 3 and 5, or 7 and 9:** those counts forget that the length bytes of a frame also go through `decodeNextByte`.
- **Why not only call 13:** the decoder does not wait for the stream to end. It returns each object the moment its last byte arrives.
:::

:::check id=prac-ser-frame-q3
Which of these are true of `ReadingFramer`?

- [x] If `writeObject` produces 80 bytes for a `Reading`, `encode` returns an array of 84 bytes
- [ ] For that 80-byte object, the four length bytes of the frame hold the number 84
- [x] Right after a call returns a `Reading`, the next byte is taken as the first length byte of a new frame
- [ ] A call that brings a length byte can return a `Reading`

- **84 bytes:** the frame is the 4 length bytes plus the 80 object bytes.
- **The length holds 80, not 84:** `encode` stores `object.length`, which counts only the object's bytes.
- **A new frame:** the call that returns a `Reading` first sets both counters back to 0. So the next byte goes into `lengthBytes[0]`.
- **Length bytes:** while `lengthCount < 4`, every call ends with `return null`.
:::

:::check id=prac-ser-frame-q4
The four length bytes of a frame are `00 00 00 C8`. Stored in a Java `byte`, the value `C8` is {{=-56|200|72}}. After `& 0xff` it becomes the `int` {{=200|-56|56}}. Without the four masks, `bytesToInt` would return {{=-56|200|0}}.

- A Java `byte` is signed. The bits `C8` mean 200 as an unsigned number, and 200 - 256 = -56 as a signed one.
- `& 0xff` removes the sign, so the value is 200 again.
- Without the masks, the byte turns into the negative `int` -56, and the length comes out wrong.
:::
:::

:::problem id=prac-ser-command title="Commands for a game scoreboard" source="materials/notes/lecture-notes.docx.pdf" kind=exercise solution_origin=derived
- A game server creates one `ScoreBoard`. It gives that same object to the protocol of every client.
- A client sends a **command object**. The server's protocol passes it to `process`, and sends the returned value back to that client.
- Every player starts with 0 points.

```java
public interface Command<T> extends Serializable {
    Serializable execute(T data);
}

public interface ScoreBoard {
    void addPoints(String player, int points);
    int pointsOf(String player);
}

// The server's protocol, trimmed to what matters here.
public class RemoteCommandInvocationProtocol<T> {
    private T data;

    public RemoteCommandInvocationProtocol(T data) { this.data = data; }

    public Serializable process(Serializable msg) {
        return ((Command<T>) msg).execute(data);
    }
}

public class AddPointsCommand implements Command<ScoreBoard> {
    private String player;
    private int points;

    public AddPointsCommand(String player, int points) {
        this.player = player;
        this.points = points;
    }

    public Serializable execute(ScoreBoard board) {
        board.addPoints(player, points);
        return board.pointsOf(player);
    }
}
```

:::check id=prac-ser-command-q1
Client A sends `new AddPointsCommand("Noa", 5)` and gets its reply. After that, client B sends `new AddPointsCommand("Noa", 3)`. No other command is sent. What does client B receive?

- [ ] 3, because the server keeps a separate `ScoreBoard` for each client
- [ ] 3, because `execute` runs on client B before the command is sent
- [x] 8, because both commands run on the server, on the one shared `ScoreBoard`
- [ ] Nothing, because `process` only runs the command and sends no reply

- **Where `execute` runs:** `process` calls it on the server, with the server's `data`. The client only builds the command and sends it.
- **Why 8:** every client's protocol holds the same `ScoreBoard`. A's command left Noa at 5, and B's command adds 3.
- **Why not a separate board:** the server creates one `ScoreBoard` and hands it to all the protocols.
- **Why there is a reply:** the protocol sends back whatever `execute` returns. Here that is the player's points.
:::

:::check id=prac-ser-command-q2
Each change below is made alone. A client then sends an `AddPointsCommand`. After which changes does the command fail to run on the server?

- [ ] `player` and `points` change from `private` to `public`
- [x] `AddPointsCommand` gets one more field, `private Thread timer = new Thread();`
- [ ] `execute` ends with `return "done";` instead of returning the points
- [x] The server is started without the class `AddPointsCommand` on its class path

- **The `Thread` field:** `Thread` is not `Serializable`, and the field is not `transient`. So `writeObject` throws `NotSerializableException` on the client, and nothing is sent.
- **The missing class:** the server cannot build an object of a class it does not know. `readObject` throws `ClassNotFoundException` before `execute` can run. The bytes hold field values, not the code of the class.
- **`private` to `public`:** access rules do not matter to the stream. The fields are written either way.
- **Returning `"done"`:** a `String` is `Serializable`, so it is a legal return value.
:::

:::check id=prac-ser-command-q3
A second command only reads the board. Fill in the blanks so that it compiles and returns the player's points.

```java
public class PointsOfCommand implements Command<ScoreBoard> {
    private String player;

    public PointsOfCommand(String player) { this.player = player; }

    public {{=Serializable|void|Thread}} execute({{=ScoreBoard|String|Command}} board) {
        return board.{{=pointsOf|addPoints|execute}}(player);
    }
}
```

- **The return type:** `Command` declares `Serializable execute(T data)`, and the reply must cross the network. So the method returns a `Serializable`.
- **The parameter:** the class implements `Command<ScoreBoard>`, so `T` is `ScoreBoard`. That is the data `process` passes in.
- **The call:** `pointsOf` returns the points. `addPoints` returns nothing and needs two arguments, and `ScoreBoard` has no `execute`.
:::
:::

:::problem id=exam-20b-q3 title="A price server" source="materials/exams/20-b.pdf" kind=exam solution_origin=derived
The interface `Stores` defines a data structure that keeps the prices of products in different stores.

```java
public interface Stores {
    List<String> getStores();
    Map<String,Integer> getProductsOfStore(String store);
    void addProductToStore(String store, String product, int price);
}
```

- **`getStores`** returns the names of the stores.
- **`getProductsOfStore`** gets a store's name, and returns that store's table: a map from product name to price.
- **`addProductToStore`** adds the product with its price to the store's table.
- `class StoresImpl` implements `Stores` safely and correctly for concurrent use.

The server works in the command-invocation pattern. A client sends a command object, and the server calls its `execute` on the `Stores` object it keeps in memory. These classes are given, as learned in class:

```java
public interface Command<T> extends Serializable {
    Serializable execute(T data);
}

public interface MessagingProtocol<T> {
    T process(T msg);
    boolean shouldTerminate();
}

public class RemoteCommandInvocationProtocol<T> implements MessagingProtocol<Serializable> {
    private T data;

    public RemoteCommandInvocationProtocol(T data) { this.data = data; }

    public Serializable process(Serializable msg) {
        return ((Command) msg).execute(data);
    }

    public boolean shouldTerminate() { return false; }
}
```

- `class ObjectEncoderDecoder` is the given encoder-decoder for `Serializable` messages. It has an empty constructor.
- `class Reactor` is the given reactor server. Its constructor takes a port, a number of threads, a protocol factory, and an encoder-decoder factory.
- The exam reminds you that all of Java's classes implement `Serializable`.

:::check id=exam-20b-q3-q1
**Part a.** The command `GetProductPrices` gets a product's name. It returns the price of that product in the different stores: a table that maps a store's name to the product's price there. Complete it.

```java
public class GetProductPrices implements Command<Stores> {
    {{=String product|Stores stores|Serializable result}};

    public GetProductPrices(String product) {
        this.product = product;
    }

    @Override
    public Serializable execute(Stores stores) {
        HashMap<String,Integer> store2price = new HashMap<>();
        for (String store : stores.{{=getStores|getProductsOfStore|execute}}()) {
            Integer price = stores.{{=getProductsOfStore|getStores|addProductToStore}}(store).get(product);
            if (price != null)
                store2price.put(store, price);
        }
        return {{=store2price|stores|product}};
    }
}
```

- **The field:** the command's argument is the product's name. It is a field, so it travels with the command to the server.
- **The loop:** `getStores` gives every store's name. For each one, `getProductsOfStore(store)` gives that store's table, and `get(product)` looks up the price.
- **`null`:** a store that does not sell the product has no entry, so it is left out.
- **The reply:** the new table is returned. The protocol sends it back to the client.
:::

:::check id=exam-20b-q3-q2
**Part a, continued.** The command `AddStoreProducts` gets a store's name and a table that maps product names to prices. It adds those products to that store in the server's `Stores` object. It has **no return value**. How does its `execute` end?

```java
@Override
public Serializable execute(Stores stores) {
    for (Map.Entry<String,Integer> entry : product2price.entrySet())
        stores.addProductToStore(store, entry.getKey(), entry.getValue());
    // ?
}
```

- [ ] With no `return` at all, after the return type is changed to `void`
- [ ] With `return stores;`, so the client gets the updated data structure
- [x] With `return null;`
- [ ] With `return this;`, so the command travels back to the client

- **Why `null`:** `Command` declares `Serializable execute(T data)`, so the method must return something. With nothing to report, the official solution returns `null`.
- **Why not `void`:** the class would no longer implement `Command`, and the given classes must not be changed.
- **Why not `stores` or `this`:** the command has no return value. Those would send a whole object back for nothing.
:::

:::check id=exam-20b-q3-q3
**Part b.** Complete the program that runs the price server on a reactor, in the command-invocation pattern.

```java
public class PriceServer {
    public static void main(String[] args) {
        Stores stores = new StoresImpl();   // one shared object
        new Reactor(
            7777,                           // port
            10,
            // protocol factory
            () -> new {{=RemoteCommandInvocationProtocol|ObjectEncoderDecoder|GetProductPrices}}<Stores>({{=stores|new StoresImpl()|7777}}),
            // encoder-decoder factory
            () -> new {{=ObjectEncoderDecoder|RemoteCommandInvocationProtocol|StoresImpl}}()
        ).serve();
    }
}
```

- **The protocol factory:** every client gets its own `RemoteCommandInvocationProtocol`, but all of them hold the same `stores` object.
- **Why not `new StoresImpl()` inside the factory:** then each client would get its own empty data structure, and no client would see another client's products.
- **The encoder-decoder factory:** commands and replies are `Serializable` objects, so the encoder-decoder is `ObjectEncoderDecoder`.
:::
:::

To sum up, the command-invocation server has one message type, a serializable command, which the server runs on its data and answers with a serializable result. The framing is a four-byte length prefix, and Java's `writeObject` and `readObject` do the rest.

- **Next:** [Databases](topic:persistence) asks how to keep data after the process ends, and why files of serialized objects are a poor way to do it.
