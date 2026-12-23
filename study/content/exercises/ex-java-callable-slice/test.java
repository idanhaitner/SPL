class Main {
    public static void main(String[] args) {
        Check.test("is a Callable", () -> {
            Object task = new SliceSum(new int[]{1}, 0, 1);
            Check.isTrue(task instanceof Callable, "SliceSum should implement Callable<Long>");
        });
        Check.test("sums only its slice", () -> {
            Check.eq(new SliceSum(new int[]{5, 1, 2, 9}, 1, 3).call(), 3L, "the sum of cells 1 and 2");
        });
        Check.test("two slices cover the array", () -> {
            int[] data = {5, 1, 2, 9};
            long total = new SliceSum(data, 0, 2).call() + new SliceSum(data, 2, 4).call();
            Check.eq(total, 17L, "the two slices together");
        });
        Check.test("the sum does not overflow", () -> {
            int[] data = {Integer.MAX_VALUE, Integer.MAX_VALUE};
            Check.eq(new SliceSum(data, 0, 2).call(), 4294967294L, "the sum of two large numbers");
        });
        Check.test("bad borders throw", () -> {
            Check.throwsA(IllegalStateException.class, () -> new SliceSum(new int[]{1, 2}, 0, 3).call(), "a slice past the end should throw IllegalStateException");
        });
    }
}
