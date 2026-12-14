import java.io.ByteArrayOutputStream;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.List;

class LineReader {
    private final ByteArrayOutputStream pending = new ByteArrayOutputStream();

    List<String> onRead(byte[] buf, int n) {
        List<String> lines = new ArrayList<>();
        for (int i = 0; i < n; i++) {
            if (buf[i] == '\n') {
                lines.add(new String(pending.toByteArray(), StandardCharsets.UTF_8));
                pending.reset();
            } else {
                pending.write(buf[i]);
            }
        }
        return lines;
    }

    int pendingBytes() {
        return pending.size();
    }
}
