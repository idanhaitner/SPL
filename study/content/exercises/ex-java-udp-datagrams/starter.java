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
        return new ArrayList<>();
    }

    static String join(List<Datagram> received) {
        return null;
    }
}
