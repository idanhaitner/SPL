class Main {
    public static void main(String[] args) {
        Check.test("most significant byte first", () -> {
            byte[] b = new byte[4];
            Length.intToBytes(1000, b);
            Check.eq(java.util.Arrays.toString(b), java.util.Arrays.toString(new byte[] {0, 0, 3, (byte) 0xE8}), "the bytes of 1000");
        });
        Check.test("a byte of 128 or more", () -> {
            Check.eq(Length.bytesToInt(new byte[] {0, 0, 3, (byte) 0xE8}), 1000, "bytesToInt of 00 00 03 E8");
        });
        Check.test("all four bytes are used", () -> {
            Check.eq(Length.bytesToInt(new byte[] {1, 2, 3, 4}), 0x01020304, "bytesToInt of 01 02 03 04");
        });
        Check.test("back and forth", () -> {
            for (int value : new int[] {0, 97, 255, 256, 70000, 16777216, Integer.MAX_VALUE}) {
                byte[] b = new byte[4];
                Length.intToBytes(value, b);
                Check.eq(Length.bytesToInt(b), value, "bytesToInt after intToBytes of " + value);
            }
        });
    }
}
