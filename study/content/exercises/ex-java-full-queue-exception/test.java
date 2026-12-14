class Main {
    public static void main(String[] args) {
        Check.test("add stores items", () -> {
            SerialQueue<String> q = new SerialQueue<>(2);
            q.add("a");
            q.add("b");
            Check.eq(q.size(), 2, "the size after two adds");
        });
        Check.test("add on a full queue throws", () -> {
            SerialQueue<String> q = new SerialQueue<>(1);
            q.add("a");
            Check.throwsA(FullQueueException.class, () -> q.add("b"), "add on a full queue should throw FullQueueException");
            Check.eq(q.size(), 1, "the size of the full queue");
        });
        Check.test("addAll stops at the first failure", () -> {
            SerialQueue<String> q = new SerialQueue<>(2);
            Check.eq(q.addAll(java.util.List.of("a", "b", "c")), 2, "the number of items added");
            Check.eq(q.size(), 2, "the size after addAll");
        });
        Check.test("addAll with room for everything", () -> {
            SerialQueue<Integer> q = new SerialQueue<>(5);
            Check.eq(q.addAll(java.util.List.of(1, 2, 3)), 3, "the number of items added");
            Check.eq(q.size(), 3, "the size after addAll");
        });
    }
}
