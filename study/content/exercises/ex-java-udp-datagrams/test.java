class Main {
    static String text(Datagram d) {
        return new String(d.data, java.nio.charset.StandardCharsets.UTF_8);
    }

    public static void main(String[] args) {
        Check.test("split cuts by size", () -> {
            java.util.List<Datagram> pieces = Datagrams.split("Hello World", 4);
            Check.eq(pieces.size(), 3, "the number of datagrams for \"Hello World\" with maxBytes 4");
            Check.eq(text(pieces.get(0)), "Hell", "the bytes of datagram 0");
            Check.eq(text(pieces.get(1)), "o Wo", "the bytes of datagram 1");
            Check.eq(text(pieces.get(2)), "rld", "the bytes of datagram 2");
            for (int i = 0; i < 3; i++) {
                Check.eq(pieces.get(i).seq, i, "the seq of datagram " + i);
                Check.eq(pieces.get(i).total, 3, "the total of datagram " + i);
            }
        });
        Check.test("an empty message is one datagram", () -> {
            java.util.List<Datagram> pieces = Datagrams.split("", 4);
            Check.eq(pieces.size(), 1, "the number of datagrams for an empty message");
            Check.eq(pieces.get(0).data.length, 0, "the length of the only datagram");
            Check.eq(Datagrams.join(pieces), "", "the joined empty message");
        });
        Check.test("join restores the order", () -> {
            java.util.List<Datagram> pieces = Datagrams.split("Hello World", 4);
            java.util.List<Datagram> arrived = java.util.List.of(pieces.get(2), pieces.get(0), pieces.get(1));
            Check.eq(Datagrams.join(arrived), "Hello World", "the message joined from datagrams 2, 0, 1");
        });
        Check.test("a lost datagram", () -> {
            java.util.List<Datagram> pieces = Datagrams.split("Hello World", 4);
            Check.eq(Datagrams.join(java.util.List.of(pieces.get(0), pieces.get(2))), null, "join without datagram 1");
            Check.eq(Datagrams.join(java.util.List.of()), null, "join of no datagrams");
        });
        Check.test("a letter split in two", () -> {
            java.util.List<Datagram> pieces = Datagrams.split("Aא", 1);
            Check.eq(pieces.size(), 3, "the number of datagrams for A and alef with maxBytes 1");
            Check.eq(Datagrams.join(pieces), "Aא", "the joined message");
        });
    }
}
