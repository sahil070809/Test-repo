package market.goodday.staff;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URI;
import java.nio.charset.StandardCharsets;
import org.json.JSONException;
import org.json.JSONObject;

final class StoreApi {
  private final URI origin;
  private final String key;

  StoreApi(String address, String key) {
    try {
      origin = URI.create(address.trim());
    } catch (IllegalArgumentException error) {
      throw new IllegalArgumentException("Enter the store's HTTPS address.");
    }
    String path = origin.getRawPath();
    boolean loopback =
        "http".equalsIgnoreCase(origin.getScheme()) && "127.0.0.1".equals(origin.getHost());
    if (origin.getHost() == null
        || origin.getRawUserInfo() != null
        || origin.getRawQuery() != null
        || origin.getRawFragment() != null
        || (path != null && !path.isEmpty() && !path.equals("/"))
        || (!loopback && !"https".equalsIgnoreCase(origin.getScheme()))) {
      throw new IllegalArgumentException("Enter the store's HTTPS address without a page path.");
    }
    if (key.isEmpty() || key.length() > 256 || !key.matches("[!-~]+"))
      throw new IllegalArgumentException("Enter a valid staff access key.");
    this.key = key;
  }

  String address() {
    return origin.toString();
  }

  JSONObject get(String path) throws IOException, JSONException {
    return request(path, "GET", null);
  }

  JSONObject request(String path, String method, JSONObject body)
      throws IOException, JSONException {
    HttpURLConnection connection =
        (HttpURLConnection) origin.resolve("/api/staff/" + path).toURL().openConnection();
    try {
      connection.setInstanceFollowRedirects(false);
      connection.setConnectTimeout(10000);
      connection.setReadTimeout(15000);
      connection.setRequestMethod(method);
      connection.setRequestProperty("Authorization", "Bearer " + key);
      connection.setRequestProperty("Accept", "application/json");
      if (body != null) {
        byte[] data = body.toString().getBytes(StandardCharsets.UTF_8);
        connection.setDoOutput(true);
        connection.setRequestProperty("Content-Type", "application/json");
        connection.setFixedLengthStreamingMode(data.length);
        try (OutputStream output = connection.getOutputStream()) {
          output.write(data);
        }
      }
      int status = connection.getResponseCode();
      if (status == 401) throw new ApiError(status, "Enter a valid staff access key.");
      if (status >= 300 && status < 400)
        throw new ApiError(status, "Use the store's final HTTPS address.");
      if (status == 404 && "GET".equals(method))
        throw new ApiError(status, "The staff API was not found at this address.");
      boolean ok = status >= 200 && status < 300;
      InputStream input = ok ? connection.getInputStream() : connection.getErrorStream();
      JSONObject reply;
      try {
        reply = readJson(input);
      } catch (JSONException error) {
        throw new ApiError(status, "The store did not return a staff API response.");
      }
      if (!ok) throw new ApiError(status, reply.optString("error", "The request failed."));
      return reply;
    } finally {
      connection.disconnect();
    }
  }

  private JSONObject readJson(InputStream input) throws IOException, JSONException {
    if (input == null) return new JSONObject();
    try (InputStream stream = input;
        ByteArrayOutputStream bytes = new ByteArrayOutputStream()) {
      byte[] buffer = new byte[8192];
      int count;
      while ((count = stream.read(buffer)) != -1) {
        if (count + bytes.size() > 4 * 1024 * 1024)
          throw new IOException("Response exceeds size limit");
        bytes.write(buffer, 0, count);
      }
      return new JSONObject(new String(bytes.toByteArray(), StandardCharsets.UTF_8));
    }
  }

  static final class ApiError extends IOException {
    final int status;

    ApiError(int status, String message) {
      super(message);
      this.status = status;
    }
  }
}
