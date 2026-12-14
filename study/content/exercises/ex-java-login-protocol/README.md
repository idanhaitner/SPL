---
title: A protocol that remembers who logged in
chapter: reactor
order: 3
lang: java
---

A protocol object **keeps the state of one conversation**. Finish `LoginProtocol`, which accepts commands only after the client has logged in, and ends the conversation on `logout`.

**Requirements**

- `String process(String msg)`, before a login:
  - `"login <name>"` (for example `"login dana"`): remember the name in the field `user` and reply `"welcome <name>"`.
  - Any other message: reply `"error: log in first"`.
- `String process(String msg)`, after a login:
  - `"logout"`: reply `"bye <name>"` and remember that the conversation is over.
  - Any other message: reply `"<name>: "` followed by the message.
- `boolean shouldTerminate()`: false until `"logout"` is processed. It already returns the field `terminate`.

**Background**

- The server calls `process` once per whole message, and asks `shouldTerminate()` after each one.
- Whether the client logged in, and as whom, must be remembered between calls. The field `user` holds it: `null` means nobody has logged in yet.
- The server gets a **fresh protocol for every client** from `protocolFactory.get()`. So one client's login must never log in another client: the state lives in the object's fields, never in a `static` field.
- `msg.startsWith("login ")` checks the start, and `msg.substring(6)` is the text after `"login "`. Compare strings with `equals`, never with `==`.

:::example
**Input:** `process("hi")`, `process("login dana")`, `process("hi")`, `process("logout")`

**Result:** `"error: log in first"`, `"welcome dana"`, `"dana: hi"`, `"bye dana"`, and now `shouldTerminate()` is true
:::

:::hint
Start with `if (user == null)`. Inside it handle the two cases of a client who has not logged in yet. After it, handle the two cases of a logged-in client.
:::

:::hint
Only the `"logout"` branch sets `terminate = true`. An error before the login does not end the conversation.
:::

:::case name="commands need a login"
Before `"login ..."`, every other message must be answered with `"error: log in first"`, and the conversation stays open.
:::

:::case name="each client has its own state"
Two `LoginProtocol` objects are two clients. Logging in on one must not log in the other, so `user` must not be `static`.
:::

:::case name="logout ends the conversation"
After `process("logout")` by a logged-in client, `shouldTerminate()` must return true.
:::
