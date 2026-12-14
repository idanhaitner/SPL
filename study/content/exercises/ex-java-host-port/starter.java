class Endpoint {
    final String host;
    final int port;

    Endpoint(String host, int port) {
        this.host = host;
        this.port = port;
    }

    static Endpoint parse(String text) {
        return null;
    }

    boolean isWellKnown() {
        return false;
    }
}
