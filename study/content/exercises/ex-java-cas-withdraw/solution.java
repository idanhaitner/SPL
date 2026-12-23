interface Cell {
    int get();
    boolean compareAndSet(int expected, int next);
}

class Account {
    static boolean withdraw(Cell balance, int amount) {
        int old;
        do {
            old = balance.get();
            if (old < amount) {
                return false;
            }
        } while (!balance.compareAndSet(old, old - amount));
        return true;
    }
}
