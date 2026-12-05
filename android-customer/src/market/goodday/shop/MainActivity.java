package market.goodday.shop;

import android.app.Activity;
import android.app.AlertDialog;
import android.content.res.ColorStateList;
import android.graphics.Typeface;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.text.InputType;
import android.view.Gravity;
import android.view.WindowInsets;
import android.webkit.CookieManager;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Button;
import android.widget.EditText;
import android.widget.LinearLayout;
import android.widget.TextView;
import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.net.URI;
import java.net.URISyntaxException;
import java.nio.charset.StandardCharsets;
import java.util.HashMap;
import java.util.Locale;
import java.util.Map;
import java.util.regex.Pattern;

public final class MainActivity extends Activity {
  private static final String DEMO = "https://goodday-app.invalid";
  private static final String ORIGIN_PREF = "store_origin";
  private static final int GREEN = 0xff203d32;
  private static final int GOLD = 0xffe6be67;
  private static final int CREAM = 0xfff5f2e9;
  private static final Pattern PHOTO =
      Pattern.compile(
          "^/(?:assets/[a-zA-Z0-9_-]+\\.(?:jpg|jpeg|png|webp)|catalog-photos/[0-9a-f]{64}\\.jpg)$");
  private static final Pattern STATUS = Pattern.compile("^/api/orders/[0-9a-fA-F-]{36}/status$");
  private static final Map<String, String> SHELL = new HashMap<>();

  static {
    SHELL.put("/index.html", "text/html");
    SHELL.put("/styles.css", "text/css");
    SHELL.put("/customer.css", "text/css");
    SHELL.put("/app.js", "text/javascript");
    SHELL.put("/store-ui.js", "text/javascript");
    SHELL.put("/customer.js", "text/javascript");
  }

  private volatile String origin;
  private WebView web;
  private TextView mode;

  @Override
  public void onCreate(Bundle state) {
    super.onCreate(state);
    LinearLayout root = new LinearLayout(this);
    root.setOrientation(LinearLayout.VERTICAL);
    root.setBackgroundColor(GREEN);
    root.setOnApplyWindowInsetsListener(
        (view, insets) -> {
          if (Build.VERSION.SDK_INT >= 30) {
            android.graphics.Insets bars =
                insets.getInsets(
                    WindowInsets.Type.systemBars() | WindowInsets.Type.displayCutout());
            int keyboard = insets.getInsets(WindowInsets.Type.ime()).bottom;
            view.setPadding(bars.left, bars.top, bars.right, Math.max(bars.bottom, keyboard));
          }
          return insets;
        });

    LinearLayout toolbar = new LinearLayout(this);
    toolbar.setGravity(Gravity.CENTER_VERTICAL);
    toolbar.setPadding(dp(16), dp(4), dp(10), dp(4));
    mode = new TextView(this);
    mode.setTextColor(GOLD);
    mode.setTextSize(13);
    mode.setTypeface(null, Typeface.BOLD);
    mode.setAccessibilityLiveRegion(android.view.View.ACCESSIBILITY_LIVE_REGION_POLITE);
    toolbar.addView(mode, new LinearLayout.LayoutParams(0, -2, 1));
    Button settings = new Button(this);
    settings.setAllCaps(false);
    settings.setText("Store settings");
    settings.setTextColor(GREEN);
    settings.setBackgroundTintList(ColorStateList.valueOf(CREAM));
    settings.setOnClickListener(view -> configureStore());
    toolbar.addView(settings);
    root.addView(toolbar);

    web = new WebView(this);
    web.setBackgroundColor(CREAM);
    configureWebView();
    root.addView(web, new LinearLayout.LayoutParams(-1, 0, 1));
    setContentView(root);
    root.requestApplyInsets();
    String saved = getPreferences(MODE_PRIVATE).getString(ORIGIN_PREF, bundledOrigin());
    openStore(saved);
  }

  private void configureWebView() {
    WebSettings settings = web.getSettings();
    settings.setJavaScriptEnabled(true);
    settings.setDomStorageEnabled(true);
    settings.setAllowFileAccess(false);
    settings.setAllowContentAccess(false);
    settings.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
    settings.setSupportMultipleWindows(false);
    settings.setJavaScriptCanOpenWindowsAutomatically(false);
    if (Build.VERSION.SDK_INT >= 26) {
      settings.setSafeBrowsingEnabled(true);
    }
    CookieManager.getInstance().setAcceptCookie(false);

    web.setWebViewClient(
        new WebViewClient() {
          @Override
          public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
            return !rootPage(request.getUrl());
          }

          @Override
          public WebResourceResponse shouldInterceptRequest(
              WebView view, WebResourceRequest request) {
            Uri url = request.getUrl();
            if (!sameOrigin(url)) return blocked(403);
            String path = url.getEncodedPath();
            if (path == null || path.isEmpty() || path.equals("/")) path = "/index.html";
            String method = request.getMethod();
            if (request.isForMainFrame()) {
              return rootPage(url) && "GET".equals(method)
                  ? asset("/index.html", SHELL.get("/index.html"))
                  : blocked(403);
            }
            if ("GET".equals(method) && SHELL.containsKey(path)) {
              return asset(path, SHELL.get(path));
            }
            boolean demo = DEMO.equals(origin);
            if (demo && "GET".equals(method) && path.equals("/catalog.demo.json")) {
              return asset(path, "application/json");
            }
            if ("GET".equals(method) && PHOTO.matcher(path).matches()) {
              if (!demo && !request.isForMainFrame()) return null;
              return asset(path, photoType(path));
            }
            if (!demo
                && (("GET".equals(method)
                        && (path.equals("/api/store") || STATUS.matcher(path).matches()))
                    || ("POST".equals(method) && path.equals("/api/orders")))) {
              return null;
            }
            return blocked(404);
          }
        });
  }

  private boolean rootPage(Uri url) {
    String path = url.getEncodedPath();
    return sameOrigin(url)
        && url.getEncodedQuery() == null
        && (path == null || path.isEmpty() || path.equals("/") || path.equals("/index.html"));
  }

  private boolean sameOrigin(Uri url) {
    return (url.getScheme() + "://" + url.getEncodedAuthority()).equalsIgnoreCase(origin);
  }

  private WebResourceResponse asset(String path, String type) {
    try {
      Map<String, String> headers = new HashMap<>();
      headers.put("Cache-Control", "no-store");
      headers.put("Referrer-Policy", "no-referrer");
      headers.put("X-Content-Type-Options", "nosniff");
      headers.put(
          "Content-Security-Policy",
          "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self'; "
              + "connect-src 'self'; frame-src 'none'; base-uri 'none'; form-action 'none'");
      return new WebResourceResponse(
          type,
          type.startsWith("image/") ? null : "UTF-8",
          200,
          "OK",
          headers,
          getAssets().open("storefront" + path));
    } catch (IOException error) {
      return blocked(404);
    }
  }

  private WebResourceResponse blocked(int status) {
    return new WebResourceResponse(
        "text/plain",
        "UTF-8",
        status,
        status == 403 ? "Forbidden" : "Not Found",
        new HashMap<>(),
        new ByteArrayInputStream(new byte[0]));
  }

  private static String photoType(String path) {
    if (path.endsWith(".png")) return "image/png";
    if (path.endsWith(".webp")) return "image/webp";
    return "image/jpeg";
  }

  private void configureStore() {
    LinearLayout content = new LinearLayout(this);
    content.setOrientation(LinearLayout.VERTICAL);
    content.setPadding(dp(24), dp(12), dp(24), dp(8));
    TextView notice = new TextView(this);
    notice.setText("Use demo shopping, or enter the HTTPS address of a Goodday Market store.");
    content.addView(notice);
    EditText field = new EditText(this);
    field.setSingleLine(true);
    field.setInputType(InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_VARIATION_URI);
    field.setHint("https://your-store.example");
    field.setContentDescription("Store address");
    if (!DEMO.equals(origin)) field.setText(origin);
    content.addView(field);
    AlertDialog dialog =
        new AlertDialog.Builder(this)
            .setTitle("Store settings")
            .setView(content)
            .setNegativeButton("Cancel", null)
            .setNeutralButton("Use demo", (unused, button) -> openStore(DEMO))
            .setPositiveButton("Connect", null)
            .show();
    dialog
        .getButton(AlertDialog.BUTTON_POSITIVE)
        .setOnClickListener(
            view -> {
              try {
                openStore(normalize(field.getText().toString()));
                dialog.dismiss();
              } catch (IllegalArgumentException error) {
                field.setError("Enter the store's HTTPS address without a page path.");
              }
            });
  }

  private void openStore(String next) {
    origin = next;
    getPreferences(MODE_PRIVATE).edit().putString(ORIGIN_PREF, origin).apply();
    mode.setText(DEMO.equals(origin) ? "DEMO STORE" : Uri.parse(origin).getHost());
    web.stopLoading();
    web.loadUrl(origin + "/");
  }

  private String bundledOrigin() {
    try (InputStream input = getAssets().open("store-origin.txt");
        ByteArrayOutputStream bytes = new ByteArrayOutputStream()) {
      byte[] buffer = new byte[256];
      int count;
      while ((count = input.read(buffer)) != -1) {
        if (bytes.size() + count > 512) return DEMO;
        bytes.write(buffer, 0, count);
      }
      return normalize(new String(bytes.toByteArray(), StandardCharsets.UTF_8));
    } catch (IOException | IllegalArgumentException error) {
      return DEMO;
    }
  }

  private static String normalize(String address) {
    URI uri = URI.create(address.trim());
    String scheme = uri.getScheme() == null ? "" : uri.getScheme().toLowerCase(Locale.ROOT);
    String host = uri.getHost();
    String path = uri.getRawPath();
    int port = uri.getPort();
    boolean loopback = scheme.equals("http") && "127.0.0.1".equals(host);
    if (host == null
        || !(scheme.equals("https") || loopback)
        || uri.getRawUserInfo() != null
        || uri.getRawQuery() != null
        || uri.getRawFragment() != null
        || (path != null && !path.isEmpty() && !path.equals("/"))
        || port == 0
        || port > 65535) {
      throw new IllegalArgumentException("Invalid store address");
    }
    if ((scheme.equals("https") && port == 443) || (loopback && port == 80)) port = -1;
    try {
      return new URI(scheme, null, host.toLowerCase(Locale.ROOT), port, null, null, null)
          .toASCIIString();
    } catch (URISyntaxException error) {
      throw new IllegalArgumentException("Invalid store address", error);
    }
  }

  @Override
  public void onBackPressed() {
    web.evaluateJavascript(
        "(function(){var d=document.querySelector('dialog[open]');"
            + "if(d&&!d.querySelector('.close-cart:disabled')){d.close();}return !!d;})()",
        result -> {
          if (!"true".equals(result)) super.onBackPressed();
        });
  }

  @Override
  protected void onDestroy() {
    ((LinearLayout) web.getParent()).removeView(web);
    web.destroy();
    super.onDestroy();
  }

  private int dp(int amount) {
    return Math.round(getResources().getDisplayMetrics().density * amount);
  }
}
