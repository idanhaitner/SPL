class Semaphore {
    private final int permits;
    private int free;

    Semaphore(int permits) {
        this.permits = permits;
        this.free = permits;
    }

    synchronized void acquire() throws InterruptedException {
        while (free == 0) {
            wait();
        }
        free--;
    }

    synchronized void release() {
        if (free < permits) {
            free++;
        }
        notify();
    }

    synchronized boolean tryAcquire() {
        if (free == 0) {
            return false;
        }
        free--;
        return true;
    }

    synchronized int available() {
        return free;
    }
}
