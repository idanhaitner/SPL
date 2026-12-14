class BoundedQueue<T> {
    private final java.util.List<T> lst = new java.util.ArrayList<>();
    private final int capacity;

    BoundedQueue(int capacity) {
        this.capacity = capacity;
    }

    synchronized void add(T obj) throws InterruptedException {
    }

    synchronized T remove() throws InterruptedException {
        return null;
    }

    synchronized int size() {
        return lst.size();
    }
}
