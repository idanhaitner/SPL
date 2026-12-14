class Endpoint {
    final String host;
    final int port;

    Endpoint(String host, int port) {
        this.host = host;
        this.port = port;
    }

    static Endpoint parse(String text) {
        int colon = text.lastIndexOf(':');
        if (colon < 0) {
            throw new IllegalArgumentException("no ':' in " + text);
        }
        String host = text.substring(0, colon);
        String portText = text.substring(colon + 1);
        if (host.isEmpty()) {
            throw new IllegalArgumentException("empty host in " + text);
        }
        if (!portText.matches("\\d{1,5}")) {
            throw new IllegalArgumentException("bad port in " + text);
        }
        int port = Integer.parseInt(portText);
        if (port > 65535) {
            throw new IllegalArgumentException("port out of range in " + text);
        }
        return new Endpoint(host, port);
    }

    boolean isWellKnown() {
        return port >= 1 && port <= 1023;
    }
}
