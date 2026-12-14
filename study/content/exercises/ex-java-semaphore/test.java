class Main {
    public static void main(String[] args) {
        Check.test("acquire takes a permit", () -> {
            Semaphore sem = new Semaphore(3);
            sem.acquire();
            sem.acquire();
            Check.eq(sem.available(), 1, "free permits after two acquires");
        });
        Check.test("tryAcquire stops at zero", () -> {
            Semaphore sem = new Semaphore(2);
            Check.eq(sem.tryAcquire(), true, "the first tryAcquire");
            Check.eq(sem.tryAcquire(), true, "the second tryAcquire");
            Check.eq(sem.tryAcquire(), false, "the third tryAcquire");
            Check.eq(sem.available(), 0, "free permits");
        });
        Check.test("release gives a permit back", () -> {
            Semaphore sem = new Semaphore(1);
            sem.acquire();
            sem.release();
            Check.eq(sem.available(), 1, "free permits after release");
            Check.eq(sem.tryAcquire(), true, "tryAcquire after release");
        });
        Check.test("release never exceeds permits", () -> {
            Semaphore sem = new Semaphore(2);
            sem.release();
            Check.eq(sem.available(), 2, "free permits after an extra release");
        });
    }
}
