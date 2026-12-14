class Main {
    public static void main(String[] args) {
        Check.test("lower id comes first", () -> {
            Account a = new Account(1, 0);
            Account b = new Account(2, 0);
            Account[] order = Bank.lockOrder(a, b);
            Check.eq(order.length, 2, "the length of the order");
            Check.isTrue(order[0] == a && order[1] == b, "lockOrder(a, b) should be [a, b]");
        });
        Check.test("both directions use one order", () -> {
            Account a = new Account(7, 0);
            Account b = new Account(3, 0);
            Account[] there = Bank.lockOrder(a, b);
            Account[] back = Bank.lockOrder(b, a);
            Check.isTrue(there[0] == b && back[0] == b, "both calls should lock the account with id 3 first");
            Check.isTrue(there[1] == a && back[1] == a, "both calls should lock the account with id 7 second");
        });
        Check.test("transfer moves money", () -> {
            Account a = new Account(1, 100);
            Account b = new Account(2, 50);
            Bank.transfer(a, b, 30);
            Check.eq(a.balance, 70, "the balance of a");
            Check.eq(b.balance, 80, "the balance of b");
        });
        Check.test("transfer back moves money", () -> {
            Account a = new Account(1, 100);
            Account b = new Account(2, 50);
            Bank.transfer(b, a, 20);
            Check.eq(a.balance, 120, "the balance of a");
            Check.eq(b.balance, 30, "the balance of b");
        });
    }
}
