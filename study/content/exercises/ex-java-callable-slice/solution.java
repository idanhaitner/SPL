import java.util.concurrent.Callable;

class SliceSum implements Callable<Long> {
    private final int[] data;
    private final int from;
    private final int to;

    SliceSum(int[] data, int from, int to) {
        this.data = data;
        this.from = from;
        this.to = to;
    }

    public Long call() {
        if (from < 0 || to > data.length) {
            throw new IllegalStateException("the slice is outside the array");
        }
        long sum = 0;
        for (int i = from; i < to; i++) {
            sum += data[i];
        }
        return sum;
    }
}
