interface MessagingProtocol<T> {
    T process(T msg);

    boolean shouldTerminate();
}

class LoginProtocol implements MessagingProtocol<String> {
    private String user = null;
    private boolean terminate = false;

    public String process(String msg) {
        if (user == null) {
            if (msg.startsWith("login ")) {
                user = msg.substring(6);
                return "welcome " + user;
            }
            return "error: log in first";
        }
        if (msg.equals("logout")) {
            terminate = true;
            return "bye " + user;
        }
        return user + ": " + msg;
    }

    public boolean shouldTerminate() {
        return terminate;
    }
}
