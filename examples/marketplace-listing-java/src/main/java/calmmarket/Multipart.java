package calmmarket;

import java.io.BufferedInputStream;
import java.io.BufferedOutputStream;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.List;
import java.util.Locale;

/** A small, bounded multipart/form-data parser for the listing form. */
final class Multipart implements AutoCloseable {
  private final List<Path> files = new ArrayList<>();
  record Part(String name, String fileName, Path file, long size, String text) {}

  @Override public void close() {
    for (Path file : files) {
      try { Files.deleteIfExists(file); }
      catch (IOException error) { System.err.println("Could not remove temporary upload"); }
    }
  }

  static final class Invalid extends Exception {
    Invalid(String message) { super(message); }
  }

  /** Returns the boundary from a multipart/form-data Content-Type, or null. */
  static String boundary(String contentType) {
    if (contentType == null) return null;
    String[] parts = contentType.split(";");
    if (!parts[0].strip().equalsIgnoreCase("multipart/form-data")) return null;
    for (int i = 1; i < parts.length; i++) {
      String parameter = parts[i].strip();
      if (parameter.toLowerCase(Locale.ROOT).startsWith("boundary=")) {
        String value = parameter.substring(9);
        if (value.length() >= 2 && value.startsWith("\"") && value.endsWith("\"")) value = value.substring(1, value.length() - 1);
        return value.isEmpty() || value.length() > 70 ? null : value;
      }
    }
    return null;
  }

  List<Part> parse(InputStream body, String boundary, int maxParts) throws Invalid, IOException {
    BufferedInputStream in = new BufferedInputStream(body);
    byte[] first = ("--" + boundary).getBytes(StandardCharsets.ISO_8859_1);
    byte[] delimiter = ("\r\n--" + boundary).getBytes(StandardCharsets.ISO_8859_1);
    if (!java.util.Arrays.equals(first, in.readNBytes(first.length))) throw new Invalid("Malformed form");
    List<Part> parts = new ArrayList<>();
    while (true) {
      int a = in.read(), b = in.read();
      if (a == '-' && b == '-') return parts;
      if (a != '\r' || b != '\n') throw new Invalid("Malformed form");
      if (parts.size() == maxParts) throw new Invalid("Too many form fields");
      ByteArrayOutputStream headers = new ByteArrayOutputStream();
      copyUntil(in, "\r\n\r\n".getBytes(StandardCharsets.US_ASCII), headers, 4096);
      parts.add(part(headers.toString(StandardCharsets.UTF_8), in, delimiter));
    }
  }

  // Look ahead only as far as one delimiter, including across buffer boundaries.
  private static long copyUntil(BufferedInputStream in, byte[] end, OutputStream out, int limit)
      throws IOException, Invalid {
    int count = 0;
    while (true) {
      int value = in.read();
      if (value == -1) throw new Invalid("Incomplete form");
      if (value == end[0]) {
        in.mark(end.length);
        int i = 1;
        while (i < end.length && in.read() == end[i]) i++;
        if (i == end.length) return count;
        in.reset();
      }
      if (++count > limit) throw new Invalid("Form field too large");
      out.write(value);
    }
  }

  private Part part(String headers, BufferedInputStream in, byte[] delimiter) throws Invalid, IOException {
    for (String line : headers.split("\r\n")) {
      int colon = line.indexOf(':');
      if (colon < 0 || !line.substring(0, colon).strip().equalsIgnoreCase("content-disposition")) continue;
      String name = null, fileName = null;
      for (String parameter : line.substring(colon + 1).split(";")) {
        String[] pair = parameter.strip().split("=", 2);
        if (pair.length != 2) continue;
        String value = pair[1].strip();
        if (value.length() >= 2 && value.startsWith("\"") && value.endsWith("\"")) value = value.substring(1, value.length() - 1);
        if (pair[0].equalsIgnoreCase("name")) name = value;
        else if (pair[0].equalsIgnoreCase("filename")) fileName = value;
      }
      if (name == null || name.isEmpty()) break;
      if (name.matches("photo[1-4]")) {
        Path path = Files.createTempFile("listing-", ".upload");
        files.add(path);
        try (OutputStream out = new BufferedOutputStream(Files.newOutputStream(path))) {
          long size = copyUntil(in, delimiter, out, Calmmarket.MAX_PHOTO_BYTES);
          return new Part(name, fileName, path, size, "");
        }
      }
      ByteArrayOutputStream out = new ByteArrayOutputStream();
      long size = copyUntil(in, delimiter, out, 64 * 1024);
      return new Part(name, fileName, null, size, out.toString(StandardCharsets.UTF_8));
    }
    throw new Invalid("Malformed form");
  }

}
