class Main {
    public static void main(String[] args) {
        Check.test("commands need a login", () -> {
            LoginProtocol protocol = new LoginProtocol();
            Check.eq(protocol.process("hi"), "error: log in first", "the reply to hi before a login");
            Check.isTrue(!protocol.shouldTerminate(), "an error should not end the conversation");
        });
        Check.test("login is welcomed", () -> {
            Check.eq(new LoginProtocol().process("login dana"), "welcome dana", "the reply to login dana");
        });
        Check.test("messages after login carry the name", () -> {
            LoginProtocol protocol = new LoginProtocol();
            protocol.process("login dana");
            Check.eq(protocol.process("hi"), "dana: hi", "the reply to hi after the login");
            Check.isTrue(!protocol.shouldTerminate(), "shouldTerminate() after an ordinary message");
        });
        Check.test("each client has its own state", () -> {
            LoginProtocol a = new LoginProtocol();
            LoginProtocol b = new LoginProtocol();
            a.process("login dana");
            Check.eq(b.process("hi"), "error: log in first", "client b's reply after only client a logged in");
            Check.eq(a.process("hi"), "dana: hi", "client a's reply");
        });
        Check.test("logout ends the conversation", () -> {
            LoginProtocol protocol = new LoginProtocol();
            protocol.process("login dana");
            Check.eq(protocol.process("logout"), "bye dana", "the reply to logout");
            Check.isTrue(protocol.shouldTerminate(), "shouldTerminate() after logout");
        });
    }
}
