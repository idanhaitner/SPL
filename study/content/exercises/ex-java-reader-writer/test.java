class Main {
    public static void main(String[] args) {
        Check.test("an empty lock lets anyone in", () -> {
            ReaderWriter rw = new ReaderWriter();
            Check.isTrue(rw.allowRead(), "a reader should be allowed into an empty lock");
            Check.isTrue(rw.allowWrite(), "a writer should be allowed into an empty lock");
        });
        Check.test("readers share, writers wait", () -> {
            ReaderWriter rw = new ReaderWriter();
            rw.readLock();
            rw.readLock();
            Check.eq(rw.readers(), 2, "active readers");
            Check.isTrue(rw.allowRead(), "another reader should be allowed");
            Check.isTrue(!rw.allowWrite(), "a writer should not be allowed while readers are inside");
        });
        Check.test("a writer is alone", () -> {
            ReaderWriter rw = new ReaderWriter();
            rw.writeLock();
            Check.eq(rw.writers(), 1, "active writers");
            Check.isTrue(!rw.allowRead(), "a reader should not be allowed while a writer is inside");
            Check.isTrue(!rw.allowWrite(), "a second writer should not be allowed");
        });
        Check.test("unlock lets the other kind in", () -> {
            ReaderWriter rw = new ReaderWriter();
            rw.readLock();
            rw.readUnlock();
            Check.eq(rw.readers(), 0, "active readers after readUnlock");
            rw.writeLock();
            rw.writeUnlock();
            Check.eq(rw.writers(), 0, "active writers after writeUnlock");
            Check.isTrue(rw.allowRead(), "a reader should be allowed again");
        });
    }
}
