---
title: Lines from a TCP stream
chapter: networking
order: 3
lang: java
---

- TCP gives a **stream of bytes**, with no marks between messages.
- One `read` returns whatever has arrived: **half a message**, or **a message and a half**.
- The print server's protocol uses a **delimiter**: every message ends with `'\n'`.
- **Task:** finish `LineReader.onRead`, which gets the result of one `read` and returns every message that is now complete.

**Requirements**

- `List<String> onRead(byte[] buf, int n)`: the server just did `int n = in.read(buf)`. Only the first `n` bytes of `buf` are new; ignore the rest of the array.
- Return, in order, every message that ended in these bytes, without its `'\n'`, decoded as UTF-8. If none ended, return an empty list.
- Bytes after the last `'\n'` are the start of the next message. Keep them in `pending`, so the next `onRead` continues from them.
- `int pendingBytes()`: how many bytes are waiting for their `'\n'`.

**Background**

- This is the class you get:

```java
class LineReader {
    private final ByteArrayOutputStream pending = new ByteArrayOutputStream();

    List<String> onRead(byte[] buf, int n) { ... }

    int pendingBytes() { ... }
}
```

- `pending.write(b)` adds one byte, `pending.toByteArray()` returns what was collected, `pending.reset()` empties it, and `pending.size()` counts it.
- `new String(bytes, StandardCharsets.UTF_8)` turns bytes into text.
- Keep **bytes**, not text, between reads. A Hebrew letter is two bytes, and a read may end between them.

:::example
**Input:** the client sends `Hello World\n` and `Bye\n`. The first read returns `Hello W` (7 bytes), and the second returns `orld\nBye\n` (9 bytes).

**Result:** the first `onRead` returns `[]`, and the second returns `["Hello World", "Bye"]`
:::

:::hint
Loop `for (int i = 0; i < n; i++)`. On `'\n'`, decode `pending`, add it to the list, and reset `pending`. On any other byte, write it to `pending`.
:::

:::hint
`buf.length` is the size of the buffer, not the number of bytes read. Use `n`.
:::

:::case name="half a message, then a message and a half"
The first read ends in the middle of a message, so nothing is complete yet. Its bytes must still be kept for the second read.
:::

:::case name="only the first n bytes count"
The buffer is bigger than what was read. Bytes after index `n - 1` are left over from before, and are not part of the stream.
:::

:::case name="a letter split between reads"
The two bytes of a Hebrew letter arrive in two reads. Decoding each read on its own would break the letter; decode only a whole line.
:::
