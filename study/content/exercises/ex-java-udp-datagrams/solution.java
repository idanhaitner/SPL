import java.io.ByteArrayOutputStream;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.List;

class Datagram {
    final int seq;
    final int total;
    final byte[] data;

    Datagram(int seq, int total, byte[] data) {
        this.seq = seq;
        this.total = total;
        this.data = data;
    }
}

class Datagrams {
    static List<Datagram> split(String message, int maxBytes) {
        byte[] bytes = message.getBytes(StandardCharsets.UTF_8);
        int total = Math.max(1, (bytes.length + maxBytes - 1) / maxBytes);
        List<Datagram> pieces = new ArrayList<>();
        for (int i = 0; i < total; i++) {
            int from = i * maxBytes;
            int to = Math.min(bytes.length, from + maxBytes);
            pieces.add(new Datagram(i, total, Arrays.copyOfRange(bytes, from, to)));
        }
        return pieces;
    }

    static String join(List<Datagram> received) {
        if (received.isEmpty()) {
            return null;
        }
        byte[][] slots = new byte[received.get(0).total][];
        for (Datagram d : received) {
            slots[d.seq] = d.data;
        }
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        for (byte[] piece : slots) {
            if (piece == null) {
                return null;
            }
            out.write(piece, 0, piece.length);
        }
        return new String(out.toByteArray(), StandardCharsets.UTF_8);
    }
}
