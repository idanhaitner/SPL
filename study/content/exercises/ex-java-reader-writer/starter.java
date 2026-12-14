class ReaderWriter {
    private int activeReaders = 0;
    private int activeWriters = 0;

    synchronized void readLock() throws InterruptedException {
    }

    synchronized void readUnlock() {
    }

    synchronized void writeLock() throws InterruptedException {
    }

    synchronized void writeUnlock() {
    }

    synchronized boolean allowRead() {
        return false;
    }

    synchronized boolean allowWrite() {
        return false;
    }

    synchronized int readers() {
        return activeReaders;
    }

    synchronized int writers() {
        return activeWriters;
    }
}
