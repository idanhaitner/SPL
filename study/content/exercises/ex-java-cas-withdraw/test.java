class Main {
    // Plays the other thread: takes `stolen` just before the first compareAndSet.
    static class BusyCell implements Cell {
        int value;
        int stolen;
        int lowest;

        BusyCell(int value, int stolen) {
            this.value = value;
            this.stolen = stolen;
            this.lowest = value;
        }

        public int get() {
            return value;
        }

        public boolean compareAndSet(int expected, int next) {
            value -= stolen;
            stolen = 0;
            if (value != expected) {
                return false;
            }
            value = next;
            lowest = Math.min(lowest, value);
            return true;
        }
    }

    public static void main(String[] args) {
        Check.test("enough money", () -> {
            BusyCell cell = new BusyCell(100, 0);
            Check.eq(Account.withdraw(cell, 80), true, "withdraw(80) from 100");
            Check.eq(cell.value, 20, "the balance");
        });
        Check.test("the whole balance", () -> {
            BusyCell cell = new BusyCell(50, 0);
            Check.eq(Account.withdraw(cell, 50), true, "withdraw(50) from 50");
            Check.eq(cell.value, 0, "the balance");
        });
        Check.test("not enough money", () -> {
            BusyCell cell = new BusyCell(30, 0);
            Check.eq(Account.withdraw(cell, 80), false, "withdraw(80) from 30");
            Check.eq(cell.value, 30, "the balance");
        });
        Check.test("another thread took the money", () -> {
            BusyCell cell = new BusyCell(100, 80);
            boolean answer = Account.withdraw(cell, 80);
            Check.isTrue(cell.lowest >= 0, "the balance went down to " + cell.lowest);
            Check.eq(answer, false, "withdraw(80) after another thread took 80");
            Check.eq(cell.value, 20, "the balance");
        });
        Check.test("retries after a small change", () -> {
            BusyCell cell = new BusyCell(100, 10);
            Check.eq(Account.withdraw(cell, 80), true, "withdraw(80) after another thread took 10");
            Check.eq(cell.value, 10, "the balance");
        });
    }
}
