class Main {
    static byte[] bytes(String text) {
        return text.getBytes(java.nio.charset.StandardCharsets.UTF_8);
    }

    static java.util.List<String> read(LineReader reader, byte[] chunk) {
        return reader.onRead(chunk, chunk.length);
    }

    public static void main(String[] args) {
        Check.test("half a message, then a message and a half", () -> {
            LineReader reader = new LineReader();
            Check.eq(read(reader, bytes("Hello W")), java.util.List.of(), "the lines after reading \"Hello W\"");
            Check.eq(reader.pendingBytes(), 7, "pendingBytes() after reading \"Hello W\"");
            Check.eq(read(reader, bytes("orld\nBye\n")), java.util.List.of("Hello World", "Bye"), "the lines after reading the other 9 bytes");
            Check.eq(reader.pendingBytes(), 0, "pendingBytes() after the last newline");
        });
        Check.test("two messages in one read", () -> {
            LineReader reader = new LineReader();
            Check.eq(read(reader, bytes("ab\ncd\nef")), java.util.List.of("ab", "cd"), "the lines in \"ab\\ncd\\nef\"");
            Check.eq(reader.pendingBytes(), 2, "pendingBytes() with \"ef\" left over");
            Check.eq(read(reader, bytes("\n\n")), java.util.List.of("ef", ""), "the lines after two more newlines");
        });
        Check.test("only the first n bytes count", () -> {
            LineReader reader = new LineReader();
            byte[] buf = bytes("hi\nXXXXX\n");
            Check.eq(reader.onRead(buf, 4), java.util.List.of("hi"), "the lines in the first 4 bytes of \"hi\\nXXXXX\\n\"");
            Check.eq(reader.pendingBytes(), 1, "pendingBytes() after reading 4 bytes");
        });
        Check.test("a letter split between reads", () -> {
            LineReader reader = new LineReader();
            byte[] all = bytes("שלום\n");
            Check.eq(reader.onRead(java.util.Arrays.copyOfRange(all, 0, 3), 3), java.util.List.of(), "the lines after the first 3 bytes");
            Check.eq(reader.onRead(java.util.Arrays.copyOfRange(all, 3, all.length), all.length - 3), java.util.List.of("שלום"), "the lines after the rest of the bytes");
        });
    }
}
