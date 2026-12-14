class Account {
    final int id;
    int balance;

    Account(int id, int balance) {
        this.id = id;
        this.balance = balance;
    }
}

class Bank {
    static Account[] lockOrder(Account x, Account y) {
        return x.id < y.id ? new Account[] { x, y } : new Account[] { y, x };
    }

    static void transfer(Account from, Account to, int amount) {
        Account[] order = lockOrder(from, to);
        synchronized (order[0]) {
            synchronized (order[1]) {
                from.balance -= amount;
                to.balance += amount;
            }
        }
    }
}
