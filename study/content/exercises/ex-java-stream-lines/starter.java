import java.io.ByteArrayOutputStream;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.List;

class LineReader {
    private final ByteArrayOutputStream pending = new ByteArrayOutputStream();

    List<String> onRead(byte[] buf, int n) {
        return new ArrayList<>();
    }

    int pendingBytes() {
        return 0;
    }
}
