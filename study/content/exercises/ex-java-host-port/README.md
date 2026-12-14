---
title: Read a host and a port
chapter: networking
order: 1
lang: java
---

- An **IP address** (or a host name) says which computer.
- A **port** says which conversation or service on that computer.
- Together they name one **endpoint**, often written as text: `host:port`.
- **Task:** finish `Endpoint.parse`, which turns that text into an `Endpoint`, and `isWellKnown`.

**Requirements**

- `static Endpoint parse(String text)`: split `text` at its **last** `':'`. The part before it is the host, and the part after it is the port.
- Throw `IllegalArgumentException` when there is no `':'`, when the host is empty, or when the port is not a valid port.
- A valid port is written with digits only (no sign, no spaces), and is a number from **0 to 65535**.
- `boolean isWellKnown()`: `true` when the port is from **1 to 1023**, the range reserved for well-known services such as HTTP on port 80.

**Background**

- This is the class you get:

```java
class Endpoint {
    final String host;
    final int port;

    Endpoint(String host, int port) {
        this.host = host;
        this.port = port;
    }

    static Endpoint parse(String text) { ... }

    boolean isWellKnown() { ... }
}
```

- `text.lastIndexOf(':')` returns the index of the last `':'`, or `-1` if there is none. `text.substring(0, i)` and `text.substring(i + 1)` give the two parts.
- `portText.matches("\\d{1,5}")` is `true` when the text is one to five digits. `Integer.parseInt` then turns it into an `int`.

:::example
**Input:** `Endpoint.parse("www.cs.bgu.ac.il:80")`

**Result:** host `"www.cs.bgu.ac.il"`, port `80`, and `isWellKnown()` is `true`
:::

:::hint
Check the digits **before** you call `Integer.parseInt`. `parseInt` happily accepts `"-1"` and `"+80"`, and neither is a port.
:::

:::hint
Five digits is not enough of a check: `99999` has five digits and is still above 65535. Compare the number too.
:::

:::case name="reads the host and the port"
Split at the last `':'`. Everything before it is the host, everything after it is the port.
:::

:::case name="the edges of the port range"
0 and 65535 are both valid ports. 65536 is not.
:::

:::case name="rejects bad text"
No `':'`, an empty host, a sign, or letters in the port must all throw `IllegalArgumentException`.
:::

:::case name="well-known ports"
Ports 1 to 1023 are well-known. Port 0 and port 1024 are not.
:::
