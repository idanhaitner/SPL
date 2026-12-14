class ReaderWriter {
    private int activeReaders = 0;
    private int activeWriters = 0;

    synchronized void readLock() throws InterruptedException {
        while (!allowRead()) {
            wait();
        }
        activeReaders++;
    }

    synchronized void readUnlock() {
        activeReaders--;
        notifyAll();
    }

    synchronized void writeLock() throws InterruptedException {
        while (!allowWrite()) {
            wait();
        }
        activeWriters++;
    }

    synchronized void writeUnlock() {
        activeWriters--;
        notifyAll();
    }

    synchronized boolean allowRead() {
        return activeWriters == 0;
    }

    synchronized boolean allowWrite() {
        return activeWriters == 0 && activeReaders == 0;
    }

    synchronized int readers() {
        return activeReaders;
    }

    synchronized int writers() {
        return activeWriters;
    }
}
