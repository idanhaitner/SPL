class BoundedQueue<T> {
    private final java.util.List<T> lst = new java.util.ArrayList<>();
    private final int capacity;

    BoundedQueue(int capacity) {
        this.capacity = capacity;
    }

    synchronized void add(T obj) throws InterruptedException {
        while (lst.size() == capacity) {
            wait();
        }
        lst.add(obj);
        notifyAll();
    }

    synchronized T remove() throws InterruptedException {
        while (lst.size() == 0) {
            wait();
        }
        T result = lst.remove(0);
        notifyAll();
        return result;
    }

    synchronized int size() {
        return lst.size();
    }
}
