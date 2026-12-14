---
title: Write a length as four bytes
chapter: serialization
order: 3
lang: java
---

A **length prefix** tells the receiver how many bytes of object follow. The length is always written in exactly four bytes, the most significant first. Finish the two helpers of `Length` that cut an `int` into four bytes and put it back together.

**Requirements**

- `static void intToBytes(int i, byte[] b)`: write the four bytes of `i` into `b[0]` to `b[3]`. `b[0]` gets the highest byte and `b[3]` the lowest.
- `static int bytesToInt(byte[] b)`: the opposite. Join `b[0]` to `b[3]` back into the `int`.
- `bytesToInt` must undo `intToBytes` for every `int`, including lengths whose bytes are 128 or more.

**Background**

- An `int` has 32 bits, which are four bytes. The operator `>>` moves bits to the right, and the cast `(byte)` keeps only the lowest eight bits. So `(byte) (i >> 8)` is the third byte.
- The operator `<<` moves bits to the left, and `|` joins the parts.
- A Java `byte` is **signed**: the byte `E8` (232) is stored as -24. Turned into an `int` it stays -24. `b[k] & 0xff` keeps only the lowest eight bits, so it gives 232 as intended.

:::example
**Input:** `intToBytes(1000, b)`, because 1000 = 3 × 256 + 232

**Result:** `b` holds `00 00 03 E8`, and `bytesToInt(b)` returns `1000`
:::

:::hint
`intToBytes` is four lines: shift by 24, 16, 8 and 0, and cast each result to `byte`.
:::

:::hint
In `bytesToInt`, write `(b[0] & 0xff) << 24`, and so on for the other three bytes, and join the four parts with `|`. Without `& 0xff`, the byte `E8` would spread ones over the high bits.
:::

:::case name="most significant byte first"
`intToBytes(1000, b)` must give `b[0] = 0`, `b[1] = 0`, `b[2] = 3`, `b[3] = (byte) 0xE8`. Writing the lowest byte first is a different order, and the receiver would read a wrong length.
:::

:::case name="a byte of 128 or more"
`bytesToInt` of `00 00 03 E8` must be `1000`. If it returns a negative number, the `& 0xff` is missing.
:::

:::case name="back and forth"
For several values, `bytesToInt` after `intToBytes` must give back the same `int`.
:::
