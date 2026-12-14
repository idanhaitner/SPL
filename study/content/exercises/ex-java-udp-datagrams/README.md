---
title: Split a message into datagrams
chapter: networking
order: 2
lang: java
---

- A UDP server receives into a fixed buffer, so the **maximal size of a datagram** is part of the protocol.
- A longer message must be sent as several datagrams.
- UDP does not promise **order** or **arrival**: the pieces may come in any order, and one may be lost.
- **Task:** finish `split`, which cuts a message into numbered datagrams, and `join`, which puts the received ones back together.

**Requirements**

- `static List<Datagram> split(String message, int maxBytes)`: encode `message` as UTF-8, and cut the bytes into pieces of `maxBytes` bytes (the last piece may be shorter). Piece number `i` becomes `new Datagram(i, total, piece)`, where `total` is the number of pieces. An empty message is **one** datagram with no bytes.
- `static String join(List<Datagram> received)`: the datagrams may be in any order. If any piece from `0` to `total - 1` is missing (or the list is empty), return `null`. Otherwise put the bytes back in the order of `seq`, and decode them as UTF-8.

**Background**

- This is the class you get. It is already written:

```java
class Datagram {
    final int seq;      // this piece's number, from 0
    final int total;    // how many pieces the message has
    final byte[] data;  // this piece's bytes

    Datagram(int seq, int total, byte[] data) { ... }
}

class Datagrams {
    static List<Datagram> split(String message, int maxBytes) { ... }

    static String join(List<Datagram> received) { ... }
}
```

- `Arrays.copyOfRange(bytes, from, to)` copies the bytes from index `from` up to, but not including, `to`.
- A `ByteArrayOutputStream` collects bytes: `out.write(piece)`, then `out.toByteArray()`.
- Cut by **bytes**, not by characters. A Hebrew letter is two bytes in UTF-8, so one datagram may hold half of it. That is fine, as long as you decode only after joining all the bytes.

:::example
**Input:** `split("Hello World", 4)`

**Result:** three datagrams: seq 0 `Hell`, seq 1 `o Wo`, seq 2 `rld`, each with total 3. Calling `join` on them in the order 2, 0, 1 returns `"Hello World"`.
:::

:::hint
The number of pieces is `(length + maxBytes - 1) / maxBytes`, rounded up. Use `Math.max(1, ...)` so that an empty message still gives one piece.
:::

:::hint
In `join`, put each datagram in an array at index `seq`. Then walk the array: an empty slot means a lost datagram.
:::

:::case name="split cuts by size"
Each piece holds at most `maxBytes` bytes, and every piece carries the same `total`.
:::

:::case name="join restores the order"
The datagrams may arrive in any order. Place each one by its `seq`.
:::

:::case name="a lost datagram"
If a piece is missing, the message cannot be rebuilt, and `join` returns `null`.
:::

:::case name="a letter split in two"
A Hebrew letter takes two bytes. With `maxBytes` 1 each byte travels alone, and only joining all the bytes before decoding gives the letter back.
:::
