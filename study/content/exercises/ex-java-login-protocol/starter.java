interface MessagingProtocol<T> {
    T process(T msg);

    boolean shouldTerminate();
}

class LoginProtocol implements MessagingProtocol<String> {
    private String user = null;
    private boolean terminate = false;

    public String process(String msg) {
        return null;
    }

    public boolean shouldTerminate() {
        return terminate;
    }
}
