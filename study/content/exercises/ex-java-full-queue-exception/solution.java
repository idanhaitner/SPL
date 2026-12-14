class FullQueueException extends Exception {
    private static final long serialVersionUID = 1L;

    FullQueueException() {
        super("full queue");
    }
}

class SerialQueue<T> {
    private final java.util.List<T> lst = new java.util.ArrayList<>();
    private final int capacity;

    SerialQueue(int capacity) {
        this.capacity = capacity;
    }

    void add(T obj) throws FullQueueException {
        if (lst.size() == capacity) {
            throw new FullQueueException();
        }
        lst.add(obj);
    }

    int addAll(java.util.List<T> items) {
        int added = 0;
        try {
            for (T item : items) {
                add(item);
                added++;
            }
        } catch (FullQueueException e) {
            // the queue is full: stop and report how many fit
        }
        return added;
    }

    int size() {
        return lst.size();
    }
}
