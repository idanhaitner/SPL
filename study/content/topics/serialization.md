---
id: serialization
title: The command-invocation server
blurb: "Serialization, and a server that runs commands its clients send as Java objects."
sources:
  - "materials/notes/lecture-notes.docx.pdf"
  - "materials/lectures/Chapter 12 - Serialization.pptx"
---

In [Communication between processes](topic:networking) you learned how two processes exchange bytes over a socket. In [Server design and the reactor](topic:reactor) you built a general server around two interfaces. A `MessageEncoderDecoder` turns messages into bytes and finds messages in the stream of bytes. A `MessagingProtocol` decides what to do with each message.

That design has a price. Every protocol so far was defined by hand, byte by byte, and each one needed its own encoder-decoder and its own protocol class. This chapter solves that problem. It builds a server whose protocol has **only one kind of message**: a Java object that is a command. The server runs the command on its data, and sends the result back.

To send an object over a socket, it must first become bytes. Turning an object into bytes is called **serialization**, so the chapter starts there.

The chapter has five parts, in this order:

1. **Why send objects.** What is tiring about a hand-made protocol, and the idea that replaces it.
2. **Serialization.** How Java turns an object into bytes and back.
3. **Fields that are left out.** Static fields, `transient` fields, and a field that breaks the write.
4. **When the class changes.** What happens when the writer and the reader have different versions of a class.
5. **The command-invocation server,** built in four steps: a command, the protocol, the object encoder-decoder, and a news-feed example with a server and a client.

## Why send objects

### The cost of a hand-made protocol

Take a small news server. It keeps news items by category. A client can publish an item, or fetch all the items of a category. With the tools of the previous chapter, you would invent a text protocol with two kinds of line:

| The client sends | The server answers |
| --- | --- |
| `PUBLISH jobs Programmer wanted` | `OK` |
| `FETCH jobs` | all the items of `jobs`, in some agreed format |

Now look at what the server's protocol class has to do with every line. The code below is only a sketch. Look at how much of it is about **taking the text apart**, and how little is about news.

```java
public String process(String msg) {
    String[] words = msg.split(" ", 3);          // take the line apart
    if (words[0].equals("PUBLISH")) {
        feed.publish(words[1], words[2]);
        return "OK";
    } else if (words[0].equals("FETCH")) {
        return String.join(";", feed.fetch(words[1]));   // build a text answer
    } else {
        return "ERROR";
    }
}
```

The server splits the line, looks at the first word, and chooses what to do. It also has to pack the answer, a list of items, into one line of text. The client has the opposite work: it builds the line, and later it splits the answer back into a list. And what if a news item itself contains a `;`?

Every new operation repeats this work. You define a new line format, add a new branch on the server, and write new packing and unpacking code on both sides. Every new server starts again from zero, with its own encoder-decoder (`MessageEncoderDecoder`) and its own "processor" (`MessagingProtocol`). That is complicated and tiring, as you will see in the assignment.

### The idea: send the command itself

Think of a restaurant kitchen. With a fixed menu, a customer can only say the name of a dish, and the kitchen has to know what every name means. That is the text protocol: a fixed list of messages, and code on the server that understands each one.

Now imagine that the customer hands the cook a **recipe card** instead. The cook does not need to know the dish. He follows the card, with the ingredients of his own kitchen, and gives back whatever comes out.

The same idea for a server: the client sends a **Java object that represents the request, together with its implementation in Java**. The object has a method that does the work. The server does not take a message apart. It calls that one agreed method, and sends back what the method returns. The reply is a Java object too.

| In the picture | In the server |
| --- | --- |
| The recipe card | The command object that the client sends |
| The kitchen's ingredients | The data that the server holds |
| The cook follows the card | The server calls the command's method on its data |
| The dish that comes out | The result object that goes back to the client |

More broadly, the server holds some data structure, and it does not define a fixed set of operations at all. A client writes its own command, the server runs it on the data, and returns the result. For example, a server holds a data structure with all the operations on the stock market. A client can write a command that runs its own algorithm on that data, to decide which shares are worth buying, and send it to the server.

This pattern has a name: a **command-invocation server**. It is a server whose protocol includes only one kind of message. The server receives a "command" from the client, runs it on its data, and returns the returned value to the client.

It gives two things:

- **No encoding by hand and no parsing.** The client sends a Java object, and does not pack it into bytes according to the type of the command. The server does not study the structure of the message. It just calls the agreed method.
- **Freedom for the client.** The client can send any command that works on the data structure the server keeps.

### Which commands a client may send

There is one limit. In our implementation, for reasons of security, a client is **not** allowed to send commands (that is, Java classes) that the server does not know.

In the picture: the cook accepts only cards for recipes that are already in the kitchen's recipe book. The card names the recipe and gives the amounts. The instructions themselves are in the book. You will see later in the chapter that this is exactly how the bytes work: they carry the name of the command's class and the values of its fields, and the code of the class must already be on the server.

:::check id=chk-ser-why
A command-invocation server receives a message from a client. What does the server do with it?

- [ ] It splits the message into words and chooses an action by the first word
- [x] It calls the one agreed method of the object, on the server's data, and sends back the result
- [ ] It stores the object and sends it to the other clients

The message is an object that brings its own behavior. The server needs no list of message types and no parsing.
:::

### Recap: why send objects

- A hand-made protocol needs its own encoder-decoder and its own protocol class, and new parsing code for every new operation.
- In a command-invocation server there is one kind of message: a command object. The server runs it on its data and returns the result, which is also an object.
- The client may send only commands whose classes the server already knows.
- To send an object through a socket, it must be turned into bytes. That is the next section.

## Serialization: an object as bytes

A socket carries bytes, and nothing else. A command lives in the client's memory as an object, with fields that may point to other objects. Before it can travel, something has to write it down as a sequence of bytes, and something on the other side has to build an object from those bytes.

Think of moving a table to another city. You cannot send the table as it is. You take it apart, write a list of the parts, and put everything in a box. At the other end, someone reads the list and builds a table from the parts. It is **a new table that looks the same**, not the one that stood in your room.

:::definition id=def-serialization title="Serialization" source="materials/lectures/Chapter 12 - Serialization.pptx"
Serialization is the representation of an object as a sequence of bytes.

- **What the bytes record:** the object's type, the shape of its fields, and the values of those fields.
- **Deserialization:** this is the reverse step, which builds an object back from the bytes.
- **Which fields survive:** both primitive fields and fields that refer to other objects are preserved.
- **Where the bytes go:** they can be written to a file or sent through a socket, so they can move between machines and between JVMs.
- **Between Java versions:** the bytes can also move between versions of Java. Compiled class files can move only to newer versions.
- **What is not preserved:** the identity of the original heap object. Reading creates a new object with the same field values.
:::

### Marking a class as Serializable

Java does not serialize every object. A class has to agree to it, by declaring `implements Serializable`.

`Serializable` is a **marker interface**: an interface that declares no methods at all. Its only job is to be a flag that says "objects of this class may be turned into bytes". The class does not have to write any method for it.

Here is the class that this section uses. The only thing to notice is the first line.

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

Without that flag, the write is refused. The class that writes objects, `ObjectOutputStream`, checks the flag first. If the class of the object does not implement `Serializable`, it throws `NotSerializableException`.

:::check id=chk-marker
Why does `class Pet` without `implements Serializable` fail in `writeObject`?

- [ ] Because `Pet` has no `writeObject` method of its own
- [x] Because `Serializable` is the marker interface the stream checks, and it declares no methods
- [ ] Because `final` classes cannot be serialized

`Serializable` is a marker interface. It has no methods, and the stream refuses any object whose class does not implement it.
:::

### Writing and reading an object

Two classes of the standard library do the work. `ObjectOutputStream` takes an object apart and writes its bytes. `ObjectInputStream` reads bytes and builds an object. Each of them wraps an ordinary byte stream, so the bytes can go to a file, to a socket, or to an array in memory.

**Writing.** The code below creates a `Pet` and writes it to a file. The one call that matters is `writeObject`.

```java
Pet pet = new Pet("Rex", Pet.Type.DOG, 3);
try (var out = new ObjectOutputStream(Files.newOutputStream(path))) {
    out.writeObject(pet);
}
```

**Reading.** The next code reads the file, maybe in another program, on another day. The call is `readObject`. It returns `Object`, because the stream cannot know at compile time what it will find. So the result is cast back to `Pet`.

```java
try (var in = new ObjectInputStream(Files.newInputStream(path))) {
    Pet copy = (Pet) in.readObject();
}
```

Follow the two pieces of code, step by step.

| Step | The program | The file |
| --- | --- | --- |
| 1 | `new Pet("Rex", DOG, 3)` creates an object, and `pet` points to it | Empty |
| 2 | `writeObject(pet)` looks at the object's class and at each field | Bytes that say: class `Pet`, with `name` = Rex, `type` = DOG, `age` = 3 |
| 3 | Later, `readObject()` reads the bytes and allocates a **new** `Pet` | Not changed |
| 4 | It fills the new object's fields: Rex, DOG, 3 | Not changed |
| 5 | The cast gives it the type `Pet`, and `copy` points to it | Not changed |

After step 5 there are two objects. They have equal contents, so `copy.name.equals(pet.name)` is true. They are not the same object, so `copy == pet` is false. A change to one of them does not touch the other. This is the new table from the picture.

The figure shows the same trip, with one extra field that the next section explains.

![writeObject saves name and age and skips the hash, which is transient. readObject builds another Pet whose hash starts as null](../../web/public/figures/serialize-object.svg)

`ObjectOutputStream` and `ObjectInputStream` are Java's built-in mechanism. There are also serialization mechanisms outside the standard library.

### What the bytes contain

It helps to know roughly what `writeObject` puts in the stream. For the `Pet` above, the bytes have two parts.

| Part of the bytes | What it holds for our object |
| --- | --- |
| A description of the class | The name `Pet`, a version number of the class, and the name and type of each field |
| The values of the fields | Rex, DOG, 3 |

Two conclusions follow from this table, and both come back later in the chapter.

**The bytes hold no code.** There are no methods and no constructor in the stream, only a class name and values. So the side that reads must **already have the class** `Pet`. The bytes only tell it which class to use and what to put in the fields.

**A field that points to another object brings that object along.** `name` is a `String`, which is an object. `writeObject` follows the reference and writes the string too. In the same way, if a `Pet` had a field `owner` of a class `Person`, then writing the pet would also write the person, and everything the person points to. Each of those classes must be `Serializable` as well.

:::check id=chk-ser-copy
A program writes `pet` with `writeObject`, and then reads the bytes into `copy` with `readObject`.

After the read, `pet` and `copy` are {{=two objects with equal field values|one object with two names}}.

The class `Pet` reaches the reader {{=only as a name, so the reader must already have the class|as compiled code inside the bytes}}.

Reading always builds a new object. The bytes hold the class name and the field values, and no code.
:::

### Recap: serialization basics

- Serialization turns an object into bytes. Deserialization builds a new object from the bytes.
- A class agrees to this with `implements Serializable`, a marker interface with no methods. Without it, `writeObject` throws `NotSerializableException`.
- `ObjectOutputStream.writeObject` writes, and `ObjectInputStream.readObject` reads and returns `Object`, so you cast.
- The bytes hold the class name and the field values, with no code. The reader must already have the class.
- The object that comes out is a new object: equal contents, a different identity.

## Fields that are left out

`writeObject` does not write every field. Two kinds of field are skipped on purpose, and a third kind makes the whole write fail.

### Static fields

A static field belongs to the class, not to any one object. There is one copy of it for the whole program. The stream writes **an object**, so a static field is not part of what it writes.

Suppose `Pet` had a counter of all the pets that were created.

```java
public static int count = 0;      // one for the whole class
```

A program creates 5 pets, so `Pet.count` is 5, and it writes one of them to a file. Another JVM, where `Pet.count` is 0, reads the file. After the read, `Pet.count` there is still 0. The value 5 was never in the bytes, so the read has nothing to put there.

### Transient fields

Sometimes a field belongs to the object, and still should not travel. The keyword **`transient`** tells the stream to skip a field.

The usual example is a cached value. Computing the hash code of a `Pet` takes some work, so the class computes it once and keeps the result in a field. In the code, look at the word `transient` in the first line.

```java
private transient Integer hash;

@Override public int hashCode() {
    if (hash == null) hash = Objects.hash(name, type, age);
    return hash;
}
```

The first call to `hashCode` finds `null`, computes the value, and saves it. Every later call returns the saved value.

What does the skipped field hold in the object that `readObject` builds? The stream has no value for it, so it gets the **default value of its type**: `null` for a reference, `0` for a number, and `false` for a `boolean`. The new object is not built by your constructor. The stream allocates it and fills the fields from the bytes, and a field with no bytes stays at its default.

Follow a `Pet` whose hash code was already computed. Say the computed value is 7741.

| Step | What happens | `name` | `hash` |
| --- | --- | --- | --- |
| 1 | The original object, after a call to `hashCode` | Rex | 7741 |
| 2 | `writeObject` writes `name`, and skips `hash` | In the bytes | Not in the bytes |
| 3 | `readObject` builds the copy | Rex | `null` |
| 4 | Someone calls `hashCode` on the copy: it finds `null` and computes again | Rex | 7741 |

Nothing was lost. A cache can always be computed again, so there is no reason to send it. That is the rule for choosing: mark a field `transient` when its value has **no meaning in another JVM**, such as a cache, a thread, or a socket.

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

### A field that cannot be serialized

You saw that `writeObject` follows every reference and writes the objects it finds. What if one of them is not `Serializable`?

Suppose a `Pet` gets a field that holds a thread, which feeds the pet in the background.

```java
public Thread feeder;        // Thread does not implement Serializable
```

Now `writeObject(pet)` reaches the field `feeder`, finds a `Thread`, and stops. The **whole call fails** with `NotSerializableException`, and no pet is written.

:::trap
If a field refers to an object whose class is not `Serializable`, such as a `Thread`, the whole `writeObject` call fails with `NotSerializableException`, even if you never meant to send that field.

- **The fix:** mark that field `transient` so it stays out of the stream, and set it again yourself after the read.
- **The rule of thumb:** everything reachable from a serializable object should itself be serializable, or be marked `transient`.
:::

With `public transient Thread feeder;` the write succeeds. In the copy, `feeder` is `null`, and the reading program starts a new thread if it needs one. That makes sense: a thread of one JVM means nothing in another.

:::check id=chk-ser-transient
A class has the fields `String title`, `transient int views`, and `static int total`. An object with `title` = "News" and `views` = 40 is written, and read in another JVM.

In the copy, `title` is {{=the text News|null}} and `views` is {{=0|40}}.

The read {{=does not change total|sets total to the writer's value}} in the reading JVM.

Only ordinary fields are written. A `transient` field comes back as the default value of its type, and a static field is not part of any object.
:::

### Recap: omitted fields

- Static fields are never written: they belong to the class, not to the object.
- `transient` fields are skipped. In the new object they hold the default value: `null`, `0`, or `false`.
- Use `transient` for values that mean nothing in another JVM: a cache, a thread, a socket.
- A reachable object that is not `Serializable` makes the whole write fail. Make its class serializable, or mark the field `transient`.

## When the class changes

So far the writer and the reader used exactly the same class. That is not always true, and this section is about what happens when they differ.

### Two versions of one class

The bytes hold a class name and field values. The reader fills an object of **its own** version of that class. Two everyday situations make the versions differ:

- **A file from the past.** You wrote a file last month. Since then you changed the class. Now the new class tries to read the old file.
- **Two programs.** A client and a server each have their own compiled copy of a class. One of them was updated, and the other was not.

In both cases the question is the same: the bytes were written by one version of the class, and they are read by another. Do they still fit?

Sometimes they clearly do. If the new class only has one more method, the old bytes fill it without any problem. Sometimes they clearly do not. If a field `age` changed from `int` to `String`, the old bytes hold four bytes of a number where the new class expects a string. Java needs a way to decide.

### The version number serialVersionUID

The decision is made with a number. **`serialVersionUID`** is a version number that you give to the class. You declare it as a field with exactly this form:

```java
private static final long serialVersionUID = 1L;
```

When an object is written, the version number of its class goes into the bytes, in the class description. When the bytes are read, the stream compares that number with the number of the reader's class.

- **The numbers are equal:** the read goes on, and the fields are filled.
- **The numbers are different:** the read fails at once with `InvalidClassException`, even if the fields themselves would have matched.

So the number is a promise that you make as the programmer. Keeping the number says: "The new class can still read the old bytes." Changing the number says: "Do not even try."

### Compatible and incompatible changes

When is it right to keep the number? The basic rule: the new class can read an old stream only when **every change since then is on the compatible list**.

| A change to the class | Compatible? | Why |
| --- | --- | --- |
| Add a field | Yes | The old bytes have no value for it, so it gets its default: `null`, `0`, or `false` |
| Change the order of the fields | Yes | The bytes name each field, so the order in the class does not matter |
| Change a field between `public`, `protected`, and `private` | Yes | Access rules do not matter to the stream |
| Add a `static` or a `transient` field | Yes | Such fields are never in the stream |
| Remove a field that is not `transient` | No | The old bytes hold a value that has no place to go |
| Change the type of a field | No | The bytes hold a value of the old type |
| Change the class hierarchy | No | The bytes describe the old parents of the class |

Here is one example followed all the way. Version 1 of `Pet` has `name`, `type`, and `age`, and declares `serialVersionUID = 1L`. A file holds one pet that version 1 wrote: Rex, DOG, 3. Now three different new versions try to read that file.

| The new version of the class | What the read does |
| --- | --- |
| Adds a field `String owner`, keeps `1L` | Succeeds. `name` = Rex, `type` = DOG, `age` = 3, and `owner` = `null` |
| Makes `age` private and moves it to the top, keeps `1L` | Succeeds. All three values are in place |
| Changes nothing in the fields, but declares `2L` | Fails with `InvalidClassException`. The numbers differ, and the fields are never compared |

The first row is the common case in practice. A class grows a field, old data stays readable, and the code must be ready to find the default value in the new field.

### Leaving the number out

What if a class declares no `serialVersionUID` at all? Then Java **computes one by itself**, from the details of the class: its name, its fields, its methods, and more.

That sounds convenient, and it is a trap. Follow a class `Badge` that has one field, `title`, and no declared number.

| Step | What happens | The number Java computes |
| --- | --- | --- |
| 1 | You write a `Badge` to a file | Some number X, saved in the bytes |
| 2 | You add one small method to `Badge`, and touch no field | A different number Y |
| 3 | The new class reads the old file | X is not Y: the read fails |

Adding a method is harmless. The bytes hold no methods at all, and the old values fit the new class perfectly. But the computed number changed, so the read is refused.

:::trap
- **The risk of leaving it out:** if you do not declare `serialVersionUID`, Java computes one from the class. Even a harmless-looking edit changes that number, and old files stop loading.
- **The fix:** declare an explicit `serialVersionUID` on every class that is part of a file format or a protocol.
:::

A command class in our server is part of a protocol: the client writes it, and the server reads it. So the same care applies there. The two sides need versions of the class that fit each other.

:::check id=chk-ser-uid
A file was written by a class with `serialVersionUID = 1L`. The class now has one more field, `int level`, and still declares `1L`. What happens when it reads the old file?

- [x] The read succeeds, and `level` is 0
- [ ] The read fails, because the old bytes have no `level`
- [ ] The read succeeds, and `level` holds a random value

Adding a field is a compatible change, and the numbers are equal. The old bytes have no value for the new field, so it gets the default of its type.
:::

### Recap: class versions

- The reader fills an object of its own version of the class, which may differ from the writer's version.
- `serialVersionUID` is a version number in the class. It is written into the bytes, and compared on every read. Different numbers mean the read fails.
- Compatible changes: adding a field, reordering fields, changing access, adding static or transient fields.
- Incompatible changes: removing a non-transient field, changing a field's type, changing the hierarchy.
- Always declare the number yourself. A number that Java computes changes with almost any edit.

## The command and the protocol

Now you have the tool: any `Serializable` object can become bytes, cross a socket, and become an object again. The rest of the chapter uses it to build the command-invocation server, in four steps:

1. **A command:** the interface that every command implements.
2. **The protocol:** the `MessagingProtocol` of this server.
3. **The encoder-decoder:** the `MessageEncoderDecoder` of this server.
4. **An example:** a news feed, with its server and a client.

This section does steps 1 and 2. They are surprisingly short.

### Step 1: a command

A command is an object that knows how to run itself on the server's data. This is the "one agreed method" from the start of the chapter. In the interface below, look at the type of the parameter and at the return type.

```java
public interface Command<T> extends Serializable {
    Serializable execute(T data);
}
```

Each part of these two lines has a reason.

- **`T`** is the type of the data that the server holds. A command for a news server is a `Command<NewsFeed>`, and its `execute` receives the news feed.
- **`extends Serializable`** is there because the command travels from the client to the server. Every command is therefore serializable.
- **The return type is `Serializable`** because the result travels back from the server to the client.

Notice who supplies what. The **client** creates the command and decides what it will do. The **server** supplies the `data` when it calls `execute`. The client never holds the data. It only describes an action on it.

### Step 2: the protocol

Recall the interface from [Server design and the reactor](topic:reactor). A `MessagingProtocol<T>` has a method `process`, which gets a message and returns the reply, and a method `shouldTerminate`, which says whether the conversation is over.

The protocol of our server has one rule: run the command on the data, and send back the result. In the code, look at the single line inside `process`.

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

Read it from the top.

The protocol is created with the server's `data`, and it keeps a reference to it. The messages of this protocol are of type `Serializable`: any object that can cross the socket.

`process` receives a message. It assumes the message is a command, so it casts it to `Command<T>`. Then it calls `execute` and passes the data. Whatever `execute` returns is the reply. That is the whole protocol.

`shouldTerminate` always returns `false`. This protocol never ends the conversation by itself.

Compare it with the text protocol at the start of the chapter. There is no `split`, no chain of `if` and `else`, and no list of message types. The object that the client sent brings its own behavior. A new operation needs a new command class, and this protocol class **does not change at all**.

:::check id=chk-ser-where-runs
A client creates a command object and sends it to the server.

The method `execute` of the command runs on {{=the server|the client}}.

The data that `execute` receives is {{=the object the server's protocol holds|an object the client sends inside the command}}.

The client only builds the command and sends it. `process` on the server calls `execute`, and passes the server's own data.
:::

### Recap: the command and the protocol

- A command implements `Command<T>`: one method, `execute`, which gets the server's data of type `T` and returns a `Serializable` result.
- Commands and results are `Serializable`, because both cross the network.
- The protocol's `process` is one line: cast the message to a command, call `execute(data)`, and return the result.
- A new operation is a new command class. The protocol stays as it is.

## The object encoder-decoder

Step 3 is the `MessageEncoderDecoder`. Its two jobs, as in every server, are encoding and framing.

**Encoding** is already solved. Java turns a `Serializable` object into bytes with `writeObject`, and back with `readObject`. What is left is **framing**: where does one object end in the stream of bytes?

### Why objects need framing

A TCP connection is a stream of bytes with no borders between messages. The sender writes one message after another. The receiver gets the bytes in pieces of any size.

Suppose a client sends two commands. The bytes of command A are 85 bytes long, and the bytes of command B are 120 bytes long. On the server, the bytes may arrive like this:

| Read | Bytes that arrive | What they are |
| --- | --- | --- |
| 1 | 60 | The first 60 bytes of A |
| 2 | 145 | The last 25 bytes of A, and then all 120 bytes of B |

Nothing in the bytes says where A ends. This is why `decodeNextByte` in the reactor's design gets the bytes **one at a time**: the decoder has to collect them, and to announce the moment a whole message is in. To do that, it must know where the message ends.

### A failed attempt: a special end byte

The line protocol of the previous chapter solved framing with a newline: a message ends at the byte `\n`. Why not put a newline after every object?

Because the bytes of an object can hold **any** value, including the value of a newline. The newline byte is the number 10. Take a `Pet` whose `age` is 10. An `int` is written as four bytes, so the object's bytes contain `00 00 00 0A`, and `0A` is 10 in hexadecimal: exactly the newline byte.

| What the sender meant | What the receiver sees |
| --- | --- |
| One object, with the byte `0A` somewhere in the middle, and then the end byte `0A` | A "message" that ends in the middle of the object, and then a second broken "message" |

The receiver cuts the object in two, and `readObject` fails on each half. Text can avoid a chosen character. Object bytes cannot, so no end byte is safe.

### The fix: a length prefix

When someone reads you a phone number, it helps if they first say "ten digits". Then you know when the number is complete, and no special closing word is needed.

That is a **length prefix**. Before the bytes of each object, the sender writes how many bytes the object has. The length is always written in exactly four bytes, so the receiver knows where the length itself ends.

| Bytes | Content |
| --- | --- |
| first 4 | the length *n* of the object's bytes |
| next *n* | the object, as written by `writeObject` |

The receiver reads four bytes and learns *n*. Then it counts *n* more bytes, whatever their values are. A byte `0A` in the middle is counted like any other byte. After the last one, the object is complete, and the next byte starts the length of the next message.

### Encoding: the object with its length in front

`encode` writes the object, and then puts its length in front. There is a small difficulty: the length is known only after the object is written. So the code first leaves four empty bytes, and fills them at the end. Look for these two moments in the code.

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

`ByteArrayOutputStream` is a stream that collects what is written to it in memory, and `toByteArray` returns everything as an array. Follow the code for a command whose serialized form is 97 bytes long.

| Step | The line | The bytes collected so far |
| --- | --- | --- |
| 1 | `bytes.write(new byte[4])` | `00 00 00 00` |
| 2 | `writeObject(message)` and `flush` | `00 00 00 00`, then the 97 bytes of the object |
| 3 | `toByteArray()` | An array of 101 bytes |
| 4 | `intToBytes(101 - 4, result)` | `00 00 00 61`, then the 97 bytes of the object |

The number 97 is `61` in hexadecimal, so the first four bytes now say 97. The array of 101 bytes is what goes to the socket.

### The length as four bytes

An `int` in Java has 32 bits, which are four bytes. `intToBytes` cuts the number into its four bytes, the most significant first. `bytesToInt` puts them back together on the other side.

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

Take the length 1000. In hexadecimal, 1000 is `00 00 03 E8`, because 3 × 256 + 232 = 1000, and 232 is `E8`. The operator `>>` moves the bits to the right, and the cast to `byte` keeps only the lowest eight bits.

| Line | What it keeps | The byte |
| --- | --- | --- |
| `b[0] = (byte) (i >> 24)` | The highest byte | `00` |
| `b[1] = (byte) (i >> 16)` | The second byte | `00` |
| `b[2] = (byte) (i >> 8)` | The third byte | `03` |
| `b[3] = (byte) i` | The lowest byte | `E8` |

`bytesToInt` does the opposite. It moves each byte back to its place with `<<`, and joins the four parts with `|`. Here that gives 3 × 256 + 232 = 1000.

**Why `& 0xff`?** A Java `byte` is signed: it holds values from -128 to 127. The byte `E8` should mean 232, but as a Java `byte` it is the negative number -24. When Java turns a negative `byte` into an `int`, it keeps it negative, and the result would be -24 instead of 1000. The operation `& 0xff` keeps only the lowest eight bits, so the byte becomes the `int` 232, as intended.

### Decoding one byte at a time

`decodeNextByte` is called once for every byte that arrives. It returns `null` while the message is not complete, and it returns the object with the byte that completes it. It works in two phases: first it collects 4 bytes of length, then exactly that many bytes of object. In the code, find the phase that each byte goes to.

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

The decoder keeps two lists between calls. `lengthBytes` collects the four bytes of the length, and `objectBytes` collects the bytes of the object. `readObjectFrom` is a small helper: it wraps the collected bytes in an `ObjectInputStream` and calls `readObject`.

A real object has dozens of bytes. To keep the trace short, pretend that an object is only 3 bytes long. Two messages arrive, one right after the other.

| Call | The byte | `lengthBytes` after the call | `objectBytes` after the call | Returns |
| --- | --- | --- | --- | --- |
| 1 | `00` | 1 byte | Empty | `null` |
| 2 | `00` | 2 bytes | Empty | `null` |
| 3 | `00` | 3 bytes | Empty | `null` |
| 4 | `03` | 4 bytes, so `objectLength` = 3 | Empty | `null` |
| 5 | First byte of the object | 4 bytes | 1 byte | `null` |
| 6 | Second byte of the object | 4 bytes | 2 bytes | `null` |
| 7 | Third byte of the object | Cleared | Cleared | **The object** |
| 8 | `00`, the next message begins | 1 byte | Empty | `null` |

Call 7 brings the third byte, and 3 is the length, so the object is complete. `readObject` builds it, both lists are cleared, and the object is returned. Call 8 therefore starts a new length. The decoder never looked at the values of the object's bytes, only at their count. That is why a byte `0A` inside an object does no harm here.

:::check id=chk-object-frame
The `ObjectEncoderDecoder` has received four bytes that encode 120, and then 119 more bytes. What does the next call to `decodeNextByte` return?

- [ ] `null`, because the length bytes are read again for every byte
- [x] the decoded `Serializable` object, because that byte is the 120th byte of the object
- [ ] an exception, because 120 bytes is too many for one object

- **The first four bytes** are the length prefix, so `objectLength` is 120.
- **After 119 object bytes,** one more completes the object, so `readObject` runs on all 120 bytes and the result is returned.
- **Both lists are then cleared,** so the next byte starts the length prefix of the next message.
:::

### A command the server does not know

The decoder ends by calling `readObject`. Remember what the bytes contain: a class name and field values, and **no code**. So `readObject` on the server looks for the class of the command among the classes that the server has.

What if the server does not have that class? Then the read fails. `readObject` throws `ClassNotFoundException`, because the class is not on the server's class path (the list of places where the JVM looks for classes).

| Step | The client | The server |
| --- | --- | --- |
| 1 | Creates a `DeleteAllCommand`, a class that only the client has | |
| 2 | `writeObject` succeeds: the bytes say "class `DeleteAllCommand`", with its field values | |
| 3 | | The decoder collects the bytes, and calls `readObject` |
| 4 | | No class with that name: `ClassNotFoundException`. Nothing runs |

So a client can send only commands that the server already knows. This is the limit from the start of the chapter, and now you can see where it comes from. It is also the safe choice. Letting clients run arbitrary code on the server is dangerous.

Supporting unknown commands would need much more:

- sending the class's code along with the object,
- loading that code on the server with a `ClassLoader`,
- sending every class that it depends on,
- a security component that limits what such code may do.

### Recap: the object encoder-decoder

- Encoding is done by `writeObject` and `readObject`. The encoder-decoder adds the framing.
- An end byte cannot frame objects, because an object's bytes may contain any value.
- The frame is a four-byte length, most significant byte first, and then the object's bytes.
- `encode` leaves four bytes, writes the object, and then fills in the length.
- `decodeNextByte` collects four length bytes, then counts that many object bytes, returns the object, and resets.
- If the server does not have the command's class, `readObject` throws `ClassNotFoundException`.

## A news feed, from client to server

Step 4 puts everything together in a real example: the news server from the start of the chapter, this time with commands.

### The data the server holds

The server's data is a news feed: news items, by category. It is described by an interface with the two operations.

```java
public interface NewsFeed {
    void publish(String category, String news);
    List<String> fetch(String category);
}
```

The class below implements it. Look at the types of the collections, and at what `fetch` returns.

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

The map goes from a category to the queue of its items. `publish` finds the queue of the category, creates it if this is the first item (`computeIfAbsent`), and adds the item. `fetch` returns the items of the category, or an empty list for a category that nobody published in.

Two choices here come from the server around this class.

**The collections are concurrent.** There is one feed, and many clients. The reactor's worker threads run the commands of different clients at the same time, on this one object. So the feed must be safe for concurrent use, as in [Synchronization](topic:synchronization).

**`fetch` returns a copy.** The result of a command goes back to the client, so it must be `Serializable`. `fetch` builds a new `ArrayList`, which is `Serializable` and safe to send. It also means the server serializes a list that no other thread is changing.

### The commands of the news feed

Each operation becomes a tiny command class. In both classes, notice the same shape: the arguments are **fields**, the constructor sets them, and `execute` uses them on the feed.

```java
public class PublishNewsCommand implements Command<NewsFeed> {
    private String category, news;

    public PublishNewsCommand(String category, String news) {
        this.category = category;
        this.news = news;
    }

    public Serializable execute(NewsFeed feed) {
        feed.publish(category, news);
        return "OK";
    }
}

public class FetchNewsCommand implements Command<NewsFeed> {
    private String category;

    public FetchNewsCommand(String category) { this.category = category; }

    public Serializable execute(NewsFeed feed) {
        return feed.fetch(category);
    }
}
```

The fields are the way arguments reach the server. The constructor runs on the client and stores the values. Serialization carries the fields across. `execute` runs on the server and reads them.

`publish` returns nothing, but `execute` must return a `Serializable`. So `PublishNewsCommand` returns the short reply `"OK"`, which also tells the client that the command was done.

### The server of the news feed

The server is the reactor of the previous chapter, with this chapter's protocol and encoder-decoder. Look at where the feed is created, and where it is used.

```java
NewsFeed feed = new NewsFeedImpl();      // one object, shared by all clients
new Reactor(7777,
            () -> new RemoteCommandInvocationProtocol<>(feed),
            () -> new ObjectEncoderDecoder(),
            20).serve();
```

The feed is created **once**, before the server. The two lambdas are factories: the reactor calls them for every client that connects. So every client gets its own protocol object and its own encoder-decoder, but all the protocol objects hold **the same** `feed`.

Both halves of that sentence matter. The encoder-decoder must be separate for each client, because it keeps the half-collected bytes of that client's message. The feed must be shared, because otherwise no client would ever see what another client published.

### A client of the news feed

A client sends commands and reads the replies. A small helper class, `RCIClient`, wraps a socket with the same encoder-decoder. Its `send(cmd)` writes `encdec.encode(cmd)` to the socket. Its `receive()` reads bytes from the socket and feeds them to `decodeNextByte` until an object comes out.

With that helper, the client's code reads almost like calls on a local object.

```java
RCIClient c = new RCIClient("132.4.5.6", 7777);

c.send(new PublishNewsCommand("jobs", "System Programmer, knowledge in C++."));
c.receive();                                   // "OK"

c.send(new FetchNewsCommand("jobs"));
List<String> news = (List<String>) c.receive();
```

The client publishes one item, and waits for the `"OK"`. Then it fetches the category, and casts the reply to a list, because `receive` returns a general `Serializable`. The full code is in the course's class material.

### One command, followed all the way

Follow the second command, `FetchNewsCommand("jobs")`, from the moment it is created until the client holds the list. Suppose its serialized form is 85 bytes long, and 85 is `55` in hexadecimal.

| Step | Where | What happens |
| --- | --- | --- |
| 1 | Client | `new FetchNewsCommand("jobs")` creates an object whose field `category` is "jobs" |
| 2 | Client | `send` calls `encode`: `writeObject` gives 85 bytes, and the length goes in front |
| 3 | On the wire | 89 bytes travel: `00 00 00 55`, then the 85 bytes of the command |
| 4 | Server | The reactor reads the bytes and passes them to `decodeNextByte`, one by one. The first 88 calls return `null` |
| 5 | Server | Call 89 completes the object. `readObject` builds a **new** `FetchNewsCommand`, with `category` = "jobs" |
| 6 | Server | `process` casts it to a command and calls `execute(feed)`, with the server's feed |
| 7 | Server | `execute` calls `feed.fetch("jobs")` and returns a new list with one item |
| 8 | Server | The reply is encoded the same way: a four-byte length, then the bytes of the list |
| 9 | On the wire | The reply's bytes travel back |
| 10 | Client | `receive` feeds the bytes to its own decoder. `readObject` builds a new `ArrayList` with the item |
| 11 | Client | The cast gives `news`, a `List<String>` with "System Programmer, knowledge in C++." |

Three things in this trace are worth saying out loud.

**The command ran on the server.** The client created it (step 1), but `execute` was called in step 6, on the server, with the server's feed. The client has no feed at all.

**Two copies were made.** The command on the server is a copy of the client's command (step 5). The list on the client is a copy of the server's list (step 10). No object is ever shared between the two processes. Only bytes cross.

**Both directions use the same frame.** The request and the reply are both a length prefix and a serialized object. The client and the server use the same `ObjectEncoderDecoder` class.

Now see the shared data at work, with two clients. The feed starts empty.

| Step | Client A | Client B | The server's feed |
| --- | --- | --- | --- |
| 1 | Sends `PublishNewsCommand("jobs", "Cook wanted")` | | `jobs`: Cook wanted |
| 2 | Receives "OK" | | Not changed |
| 3 | | Sends `FetchNewsCommand("jobs")` | Not changed |
| 4 | | Receives a list with "Cook wanted" | Not changed |

B sees what A published, although A and B never talk to each other, and each has its own protocol object on the server. Both protocol objects hold the same feed.

:::check id=chk-ser-shared
A programmer changes the server so that `new NewsFeedImpl()` is called inside the protocol factory, once for every client. Client A publishes an item in `jobs`. Then client B fetches `jobs`. What does B receive?

- [ ] A list with A's item
- [x] An empty list, because B's protocol holds a different feed
- [ ] An exception, because two feeds cannot exist in one server

Each protocol object would get its own empty feed. A's command changes A's feed, and B's command reads B's feed. The feed must be created once and given to every protocol.
:::

### Writing your own commands

Typical tasks with this server start from a data interface, such as `NewsFeed`, and ask you to write the command classes, the server's `main`, or a client's `main`. Four rules cover them.

**A command's arguments are its fields.** The constructor sets them on the client, and they travel with the object. `execute` gets only the server's data as a parameter.

**`execute` always returns a `Serializable`.** When the operation has nothing to return, send back a short reply such as `"OK"`. Returning `null` is also possible. Remember from the reactor chapter that a protocol that returns `null` sends no reply, so the client must not wait for one.

**One shared data object.** Create it once, before the server, and pass the same object to every protocol. It must be safe for concurrent use.

**The same parts fit other servers.** The two factories also fit the course's other servers, such as thread-per-client. Only the `new Reactor(...)` line changes.

### Recap: the news-feed server

- The data is one `NewsFeed` object, safe for concurrent use, created once and shared by all the protocols.
- Each operation is a small command class. Its arguments are fields, and its `execute` calls the feed.
- The server is the reactor, with `RemoteCommandInvocationProtocol` and `ObjectEncoderDecoder`.
- A command is created on the client, travels as bytes, is rebuilt on the server, and runs there. The result travels back the same way.

## What we learned

**The idea.** A hand-made protocol needs parsing code for every message. A command-invocation server has one kind of message, a command object. The server calls its `execute` on the server's data, and sends back the result.

**Serialization.** `writeObject` turns a `Serializable` object into bytes, and `readObject` builds a new object from them. The bytes hold the class name and the field values, and no code, so the reader must already have the class.

**Omitted fields.** Static and `transient` fields are not written. A `transient` field comes back as `null`, `0`, or `false`. A reachable object that is not `Serializable` makes the write fail.

**Versions.** `serialVersionUID` is the version number of a class. Equal numbers and only compatible changes: the read works. Different numbers: the read fails. Declare the number yourself.

**The server.** A command implements `Command<T>`. The protocol casts the message and calls `execute(data)`. The encoder-decoder frames each object with a four-byte length. The data is one object, shared by all clients and safe for concurrent use.

| I need to... | Use |
| --- | --- |
| Let objects of a class become bytes | `implements Serializable` |
| Write an object, or read one | `writeObject`, or `readObject` and a cast |
| Keep a field out of the bytes | `transient` |
| Keep old bytes readable after a change | An explicit `serialVersionUID`, and only compatible changes |
| Add an operation to the server | A new class that implements `Command<T>` |
| Pass arguments to the server | Fields of the command, set by its constructor |
| Mark where an object ends in the stream | A four-byte length prefix |
| Let all clients work on the same data | One data object, given to every protocol |

- **Next:** [Databases](topic:persistence) asks how to keep data after the process ends, and why files of serialized objects are a poor way to do it.

## Practice

:::problem id=prac-ser-idea title="Two designs for a chat server" source="materials/notes/lecture-notes.docx.pdf" kind=exercise solution_origin=derived
A chat server keeps one `ChatRooms` object in memory. Two designs are on the table.

- **Design 1, a text protocol.** The client sends lines such as `JOIN sports` and `SAY sports hello`. The server splits each line, looks at the first word, and chooses what to do.
- **Design 2, a command-invocation server.** The client sends an object that implements `Command<ChatRooms>`. The server's protocol has the single method below.

```java
public interface ChatRooms {
    void join(String room, String user);
    void say(String room, String text);
}

public interface Command<T> extends Serializable {
    Serializable execute(T data);
}

// The server's protocol in design 2, trimmed to what matters here.
public class ChatProtocol {
    private ChatRooms rooms;

    public ChatProtocol(ChatRooms rooms) { this.rooms = rooms; }

    public Serializable process(Serializable msg) {
        return ((Command<ChatRooms>) msg).execute(rooms);
    }
}
```

:::check id=prac-ser-idea-q1
In design 2, a message arrives from a client. What does the server do with it?

- [ ] It reads the first word of the message, and chooses an action by it
- [x] It calls the object's `execute` on the server's `ChatRooms`, and sends back what `execute` returns
- [ ] It sends the object to the client's own `ChatRooms`, and waits for the client to run it
- [ ] It saves the object to a file, and answers "OK"

- **One kind of message:** every message is a command, so the server has nothing to choose and nothing to take apart.
- **Where it runs:** `process` runs on the server, and passes the server's `rooms`.
- **The reply:** whatever `execute` returns goes back to the client.
:::

:::check id=prac-ser-idea-q2
The team wants a new operation: leaving a room.

In design 1, the server needs {{=a new line format and a new branch that parses it|only a new command class|no change at all}}.

In design 2, the team writes {{=a new command class|a new protocol class|a new encoder-decoder}}, and the method `process` {{=does not change|gets a new branch}}.

In design 2, the new class must be known to {{=both the client and the server|only the client|only the server}}.

- A command brings its own behavior, so the protocol stays one line.
- The bytes that travel hold field values and no code. The server can run only a command whose class it already has.
:::
:::

:::problem id=prac-ser-roundtrip title="A customer goes to a file and back" source="materials/notes/lecture-notes.docx.pdf" kind=exercise solution_origin=derived
A shop program saves a customer to a file, and reads it later.

- The program runs `Customer c = new Customer("Dana", new Address("Haifa"));`.
- It writes `c` to a file with `writeObject`.
- Later it runs `Customer copy = (Customer) in.readObject();` on that file.

```java
public class Address implements Serializable {
    public String city;

    public Address(String city) { this.city = city; }
}

public class Customer implements Serializable {
    public String name;
    public Address home;

    public Customer(String name, Address home) {
        this.name = name;
        this.home = home;
    }
}
```

:::check id=prac-ser-roundtrip-q1
Which of these are true after the read?

- [x] `copy.home.city` is "Haifa"
- [ ] `copy == c` is true
- [ ] `copy.home == c.home` is true
- [x] Setting `copy.name` to "Noa" leaves `c.name` as "Dana"

- **The address travels too:** `writeObject` follows the field `home` and writes the `Address` object as well.
- **New objects:** `readObject` builds a new `Customer` and a new `Address`. They have equal values, and they are not the original objects.
- **Independent:** a change to the copy does not touch the original.
:::

:::check id=prac-ser-roundtrip-q2
The file is copied to another computer, and a different program reads it there.

The file holds {{=the class names and the field values|the compiled code of the two classes|the memory addresses of the two objects}}.

So the program on the other computer {{=must already have the classes Customer and Address|gets the two classes from the file}}.

The call `readObject` returns {{=Object, so the program casts the result|Customer, so no cast is needed}}.

- The bytes record the object's type, the shape of its fields, and their values. They hold no code.
- The stream cannot know at compile time what it will read, so `readObject` returns `Object`.
:::
:::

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
- **`cachedRank` does not:** the keyword `transient` tells the stream to skip that field. In the copy it is `null`, the default value of its type.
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
:::

:::problem id=prac-ser-thread-field title="A field that breaks the write" source="materials/lectures/Chapter 12 - Serialization.pptx" kind=exercise solution_origin=derived
`Session` implements `Serializable`, and one of its fields holds a `Thread`. The class `Thread` does not implement `Serializable`.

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
The program writes a new `Session` that holds a real `Thread`. What happens?

- [x] The write throws, because a thread cannot be serialized
- [ ] It works, because `Session` is `Serializable`
- [ ] It works, and the thread is silently skipped
- [ ] The compiler rejects `Session`

- **The rule:** every object that the fields reach must be `Serializable`, unless the field is `transient`.
- **When it fails:** at run time, inside `writeObject`, and not at compile time. The whole write fails, so `user` is not written either.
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
:::

:::problem id=prac-ser-version title="Reading an old file" source="materials/lectures/Chapter 12 - Serialization.pptx" kind=exercise solution_origin=derived
A file was written with this version of the class. Now you change the class and try to read that old file.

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

- **Compatible:** adding a field, reordering fields, and changing a field between `public`, `protected`, and `private` are all on the compatible list. The added field `level` gets the default value 0.
- **Changing a field's type:** this is on the incompatible list, because the bytes in the file hold an `int`.
- **Changing `serialVersionUID`:** a mismatch makes the read fail, even if the fields themselves would have matched.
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
Each change is made alone. After which changes does the command fail to run on the server?

- [ ] Its private fields become public
- [x] It gets a new field holding a `Thread`
- [ ] It returns a text reply instead of the points
- [x] The server does not have the command's class

- **A `Thread` field:** a thread cannot be serialized, so the client cannot even send the command.
- **A missing class:** the bytes hold field values, not code, so the server needs the class to build the object.
- **The other two:** access rules do not matter to the stream, and a text reply is a legal `Serializable` result.
:::

:::

:::problem id=prac-ser-void-command title="A command for a library shelf" source="materials/notes/lecture-notes.docx.pdf" kind=exercise solution_origin=derived
A library server keeps one `Shelf` object, and works as a command-invocation server. You have to write the command `AddBookCommand`, which adds one book to the shelf.

```java
public interface Shelf {
    void addBook(String title);
    int count();
}

public interface Command<T> extends Serializable {
    Serializable execute(T data);
}

// The server's protocol, trimmed to what matters here.
public class ShelfProtocol {
    private Shelf shelf;

    public ShelfProtocol(Shelf shelf) { this.shelf = shelf; }

    public Serializable process(Serializable msg) {
        return ((Command<Shelf>) msg).execute(shelf);
    }
}
```

:::check id=prac-ser-void-command-q1
The client writes `new AddBookCommand("Dune")` and sends the object.

The title is kept as {{=a field that the constructor sets|a second parameter of execute|a static field of the class}}.

The parameter that `execute` receives is {{=the server's Shelf|the title of the book|the client's socket}}.

The constructor runs on {{=the client|the server}}, and `execute` runs on {{=the server|the client}}.

- The interface fixes `execute` to one parameter, the data. So the arguments travel as fields of the command.
- Serialization carries the fields from the client to the server.
:::

:::check id=prac-ser-void-command-q2
`addBook` returns nothing. The client calls `receive()` after it sends the command, and waits for a reply object. What should `execute` return?

- [x] A short reply such as the text "OK", which is a `Serializable` object
- [ ] The `Shelf` itself, so the client can call `count` on it
- [ ] Nothing: declare `execute` as `void` in this one command
- [ ] A new `Thread` that adds the book later

- **Why "OK":** `execute` must return a `Serializable`, and the waiting client needs some object to arrive.
- **Why not the shelf:** the data stays on the server. The client would only get a copy, and the interface `Shelf` does not even promise to be `Serializable`.
- **Why not `void`:** the class would no longer implement `Command`.
- **Why not a thread:** a `Thread` is not `Serializable`, so it cannot be a result.
:::
:::

:::problem id=prac-ser-length-prefix title="Where does a parcel end" source="materials/notes/lecture-notes.docx.pdf" kind=exercise solution_origin=derived
A delivery app sends `Parcel` objects to a server over one TCP socket, one after another. Each object is turned into bytes with `writeObject`.

```java
public class Parcel implements Serializable {
    public String address;
    public int weight;
}
```

The server receives the bytes as one long stream, and has to find where each object ends.

:::check id=prac-ser-length-prefix-q1
A first version sends the bytes of each object, and then one newline byte (the value 10) to mark the end. The server cuts the stream at every byte with the value 10. Why is this wrong?

- [x] The bytes of an object may contain the value 10 themselves, for example in a parcel whose `weight` is 10
- [ ] A newline takes two bytes, so the server cuts one byte too early
- [ ] `writeObject` cannot write to a socket, only to a file
- [ ] TCP removes newline bytes from the stream

- **Any value can appear:** an `int` with the value 10 is written as four bytes, and the last of them is 10. The server would cut the object in the middle.
- **Text is different:** a line of text can avoid the newline character. The bytes of an object cannot avoid any value.
:::

:::check id=prac-ser-length-prefix-q2
The fixed version sends a length in exactly four bytes, and then the bytes of the object. For one parcel, `writeObject` produced 200 bytes.

The sender writes {{=204|200|196}} bytes for this parcel.

The server knows the parcel is complete {{=after it counts 200 bytes that follow the length|when a byte with the value 10 arrives|when the client closes the socket}}.

A byte with the value 10 inside the parcel is {{=counted like any other byte|treated as the end of the parcel}}.

- Four bytes of length and 200 bytes of object are 204 bytes.
- The server counts bytes and does not look at their values, so no value is special.
:::
:::

:::problem id=prac-ser-frame title="Framing sensor readings" source="materials/notes/lecture-notes.docx.pdf" kind=exercise solution_origin=derived
- A weather station sends `Reading` objects to a server over one socket.
- `ReadingFramer` puts a **four-byte length** in front of each object, most significant byte first.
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
Two frames arrive one right after the other. To keep the numbers small, suppose the object in the first frame is 3 bytes long, and the object in the second frame is 2 bytes long.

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
:::

:::problem id=prac-ser-server-class title="The command class on the two sides" source="materials/notes/lecture-notes.docx.pdf" kind=exercise solution_origin=derived
A drawing server works as a command-invocation server. A client sends a `RotateCommand` object. The client's program was compiled with this version of the class:

```java
public interface Command<T> extends Serializable {
    Serializable execute(T data);
}

public interface Canvas {
    void rotate(int degrees);
}

public class RotateCommand implements Command<Canvas> {
    private static final long serialVersionUID = 1L;
    private int degrees;

    public RotateCommand(int degrees) { this.degrees = degrees; }

    public Serializable execute(Canvas canvas) {
        canvas.rotate(degrees);
        return "OK";
    }
}
```

The server is a separate program, with its own compiled classes. Each question describes what the server has.

:::check id=prac-ser-server-class-q1
The server's program does not contain the class `RotateCommand` at all. The client sends `new RotateCommand(90)`. What happens?

- [ ] The server runs the code of `execute` that arrived inside the bytes
- [x] The server fails while it rebuilds the object, because it has no class with that name
- [ ] The client fails in `writeObject`, because it checks the server's classes first
- [ ] The server skips the message and sends back the text "OK"

- **No code in the bytes:** the bytes hold the name `RotateCommand` and the value 90. The code of `execute` must already be on the server.
- **The failure:** `readObject` on the server throws `ClassNotFoundException`, and nothing runs.
- **The client cannot know:** `writeObject` only looks at the client's own object.
:::

:::check id=prac-ser-server-class-q2
Now the server does have a class `RotateCommand`, but it may be a different version from the client's.

If the server's version declares `serialVersionUID = 2L` and is otherwise identical, the read on the server {{=fails|succeeds}}.

If the server's version declares `1L` and has one more field, `private int speed;`, the read on the server {{=succeeds, and speed is 0|fails|succeeds, and speed holds a random value}}.

- **Different numbers:** the stream compares the number in the bytes with the number of the reader's class. A mismatch makes the read fail, even when the fields match.
- **An added field:** this is a compatible change. The bytes have no value for `speed`, so it gets the default value of an `int`.
:::
:::

:::problem id=prac-ser-journey title="One vote, from the client to the server and back" source="materials/notes/lecture-notes.docx.pdf" kind=exercise solution_origin=derived
A poll server keeps one `Poll` object, and works as a command-invocation server. Messages in both directions are framed as a four-byte length, and then the bytes that `writeObject` produced.

```java
public interface Poll {
    void vote(String option);
    int votesFor(String option);
}

public interface Command<T> extends Serializable {
    Serializable execute(T data);
}

public class VoteCommand implements Command<Poll> {
    private String option;

    public VoteCommand(String option) { this.option = option; }

    public Serializable execute(Poll poll) {
        poll.vote(option);
        return poll.votesFor(option);
    }
}

// The server's protocol, trimmed to what matters here.
public class PollProtocol {
    private Poll poll;

    public PollProtocol(Poll poll) { this.poll = poll; }

    public Serializable process(Serializable msg) {
        return ((Command<Poll>) msg).execute(poll);
    }
}
```

A client runs `new VoteCommand("pizza")`, sends the object, and waits for the reply.

:::check id=prac-ser-journey-q1
The constructor of `VoteCommand` runs on {{=the client|the server}}, and `writeObject` for the command runs on {{=the client|the server}}.

The method `execute` runs on {{=the server|the client}}.

The object that `execute` runs on is {{=a copy that readObject built on the server|the very object that the client created}}.

- The client builds the command and turns it into bytes.
- Only bytes cross the socket. The server builds a new `VoteCommand` from them, with the same `option`, and runs that copy on its own `Poll`.
:::

:::check id=prac-ser-journey-q2
Before the command arrives, "pizza" has 4 votes on the server.

From the client to the server travels {{=a length and the serialized command|only the text pizza|the compiled code of execute}}.

From the server to the client travels {{=a length and the serialized number 5|the whole Poll object|a length and the serialized number 4}}.

- **The request:** the frame holds the command object, with its field `option`.
- **The reply:** `execute` adds the vote and then returns `votesFor("pizza")`, which is 5. The protocol sends back what `execute` returns, framed the same way.
- **The poll stays on the server.** The client gets only the result.
:::
:::

:::problem id=prac-ser-shared-feed title="A guest book for all the clients" source="materials/notes/lecture-notes.docx.pdf" kind=exercise solution_origin=derived
A guest-book server lets every client sign its name and read all the names. It works as a command-invocation server on a reactor.

- `class Reactor` is the given reactor server. Its constructor takes a port, a protocol factory, an encoder-decoder factory, and a number of worker threads. It calls each factory once for every client that connects.
- `class RemoteCommandInvocationProtocol` is the given protocol. It is created with the data object, and its `process` calls `execute` of the command it receives on that data.
- `class ObjectEncoderDecoder` is the given encoder-decoder for `Serializable` messages.

```java
public interface GuestBook {
    void sign(String name);
    List<String> names();
}

public class GuestBookImpl implements GuestBook {
    private ConcurrentLinkedQueue<String> signed = new ConcurrentLinkedQueue<>();

    public void sign(String name) { signed.add(name); }

    public List<String> names() { return new ArrayList<>(signed); }
}

// The server's main
GuestBook book = new GuestBookImpl();
new Reactor(7777,
            () -> new RemoteCommandInvocationProtocol<>(book),
            () -> new ObjectEncoderDecoder(),
            20).serve();
```

:::check id=prac-ser-shared-feed-q1
A programmer changes the protocol factory to `() -> new RemoteCommandInvocationProtocol<>(new GuestBookImpl())`. Client A signs "Dana". Then client B asks for all the names. What does B receive?

- [ ] A list with "Dana"
- [x] An empty list
- [ ] An exception, because a server may hold only one guest book
- [ ] A list with "Dana" twice

- **A book for each client:** the factory runs once for every client, so now every protocol gets its own new, empty guest book.
- **What goes wrong:** A's command signs A's book, and B's command reads B's book.
- **The rule:** create the data object once, before the server, and give the same object to every protocol.
:::

:::check id=prac-ser-shared-feed-q2
Back to the original code, with one shared book.

`GuestBookImpl` uses a concurrent collection because {{=worker threads may run commands of different clients on the book at the same time|serialization works only with concurrent collections|each client keeps its own copy of the book}}.

`names` returns a new `ArrayList` because the result {{=is serialized and sent to the client|must be sorted before it is sent|is added to the book again}}.

- **One object, many threads:** the reactor has 20 worker threads, and all the protocols hold the same book. Two commands can run on it together, so it must be safe for concurrent use.
- **A copy to send:** the result of a command travels to the client, so it must be `Serializable`. An `ArrayList` is, and no other thread changes this new list while it is written.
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

The server works in the command-invocation pattern. A client sends a command object, and the server calls its `execute` on the `Stores` object it keeps in memory. These classes are given:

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
- Assume that all of Java's library classes, such as `String` and the lists and maps, implement `Serializable`.

:::check id=exam-20b-q3-q1
**Part a.** The command `GetProductPrices` gets a product's name. It returns a table from each store's name to the product's price there.

The product's name is kept as {{=a field of the command|a field of the server|a static variable}}, so that it {{=travels to the server|stays on the client|is shared by all clients}}.

For a store that does not sell the product, the command {{=leaves the store out|adds price zero|throws an exception}}.

- The command object is serialized with its fields, so a field is the way to pass the product's name to the server.
- `execute` goes over the stores of the server's `Stores`, and returns a new table as the reply.
- A store without the product has no price to report, so it does not appear in the table.
:::

:::check id=exam-20b-q3-q3
**Part b.** The price server runs on a reactor, in the command-invocation pattern.

All clients' protocols get {{=one shared Stores object|a new Stores object each|no Stores object}}.

Each client gets {{=its own protocol object|one protocol shared by all|no protocol}}.

The messages are decoded as {{=serialized objects|lines of text|fixed-size numbers}}.

- With a new `Stores` for each client, nobody would see the products that others added.
- The factories create a protocol and an encoder-decoder for every client that connects.
- Commands and replies are `Serializable` objects, so the encoder-decoder is the `ObjectEncoderDecoder`.
:::
:::
