class Main {
    public static void main(String[] args) {
        Check.test("add then remove", () -> {
            BoundedQueue<String> q = new BoundedQueue<>(2);
            q.add("a");
            Check.eq(q.size(), 1, "the size after one add");
            Check.eq(q.remove(), "a", "the item removed");
            Check.eq(q.size(), 0, "the size after remove");
        });
        Check.test("items come out in order", () -> {
            BoundedQueue<Integer> q = new BoundedQueue<>(3);
            q.add(1);
            q.add(2);
            q.add(3);
            Check.eq(q.remove(), 1, "the first item removed");
            Check.eq(q.remove(), 2, "the second item removed");
            Check.eq(q.remove(), 3, "the third item removed");
        });
        Check.test("fill to capacity, then make room", () -> {
            BoundedQueue<Integer> q = new BoundedQueue<>(2);
            q.add(1);
            q.add(2);
            Check.eq(q.size(), 2, "the size of a full queue");
            Check.eq(q.remove(), 1, "the item removed from a full queue");
            q.add(3);
            Check.eq(q.size(), 2, "the size after making room and adding");
            Check.eq(q.remove(), 2, "the next item");
            Check.eq(q.remove(), 3, "the last item");
        });
        Check.test("add and remove use the lock", () -> {
            Check.isTrue(java.lang.reflect.Modifier.isSynchronized(BoundedQueue.class.getDeclaredMethod("add", Object.class).getModifiers()), "add should be synchronized");
            Check.isTrue(java.lang.reflect.Modifier.isSynchronized(BoundedQueue.class.getDeclaredMethod("remove").getModifiers()), "remove should be synchronized");
        });
    }
}
