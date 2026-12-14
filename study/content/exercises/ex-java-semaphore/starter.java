class Semaphore {
    private final int permits;
    private int free;

    Semaphore(int permits) {
        this.permits = permits;
        this.free = permits;
    }

    synchronized void acquire() throws InterruptedException {
    }

    synchronized void release() {
    }

    synchronized boolean tryAcquire() {
        return false;
    }

    synchronized int available() {
        return free;
    }
}
