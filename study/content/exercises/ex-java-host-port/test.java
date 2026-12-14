class Main {
    public static void main(String[] args) {
        Check.test("reads the host and the port", () -> {
            Endpoint web = Endpoint.parse("www.cs.bgu.ac.il:80");
            Check.eq(web.host, "www.cs.bgu.ac.il", "the host of www.cs.bgu.ac.il:80");
            Check.eq(web.port, 80, "the port of www.cs.bgu.ac.il:80");
            Endpoint local = Endpoint.parse("127.0.0.1:7000");
            Check.eq(local.host, "127.0.0.1", "the host of 127.0.0.1:7000");
            Check.eq(local.port, 7000, "the port of 127.0.0.1:7000");
        });
        Check.test("the edges of the port range", () -> {
            Check.eq(Endpoint.parse("localhost:0").port, 0, "the port of localhost:0");
            Check.eq(Endpoint.parse("localhost:65535").port, 65535, "the port of localhost:65535");
            Check.throwsA(IllegalArgumentException.class, () -> Endpoint.parse("localhost:65536"), "localhost:65536 should be rejected");
            Check.throwsA(IllegalArgumentException.class, () -> Endpoint.parse("localhost:99999"), "localhost:99999 should be rejected");
        });
        Check.test("rejects bad text", () -> {
            Check.throwsA(IllegalArgumentException.class, () -> Endpoint.parse("localhost"), "text with no ':' should be rejected");
            Check.throwsA(IllegalArgumentException.class, () -> Endpoint.parse(":80"), "an empty host should be rejected");
            Check.throwsA(IllegalArgumentException.class, () -> Endpoint.parse("localhost:"), "an empty port should be rejected");
            Check.throwsA(IllegalArgumentException.class, () -> Endpoint.parse("localhost:-1"), "a negative port should be rejected");
            Check.throwsA(IllegalArgumentException.class, () -> Endpoint.parse("localhost:+80"), "a port with a sign should be rejected");
            Check.throwsA(IllegalArgumentException.class, () -> Endpoint.parse("localhost:http"), "a port with letters should be rejected");
        });
        Check.test("well-known ports", () -> {
            Check.eq(Endpoint.parse("h:80").isWellKnown(), true, "isWellKnown() for port 80");
            Check.eq(Endpoint.parse("h:1").isWellKnown(), true, "isWellKnown() for port 1");
            Check.eq(Endpoint.parse("h:1023").isWellKnown(), true, "isWellKnown() for port 1023");
            Check.eq(Endpoint.parse("h:1024").isWellKnown(), false, "isWellKnown() for port 1024");
            Check.eq(Endpoint.parse("h:0").isWellKnown(), false, "isWellKnown() for port 0");
        });
    }
}
