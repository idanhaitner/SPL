interface Cell {
    int get();
    boolean compareAndSet(int expected, int next);
}

class Account {
    static boolean withdraw(Cell balance, int amount) {
        return false;
    }
}
