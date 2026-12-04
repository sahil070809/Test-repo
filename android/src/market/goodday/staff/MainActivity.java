package market.goodday.staff;

import android.app.Activity;
import android.app.AlertDialog;
import android.content.Intent;
import android.content.res.ColorStateList;
import android.graphics.Typeface;
import android.graphics.drawable.GradientDrawable;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.text.InputFilter;
import android.text.InputType;
import android.view.View;
import android.view.WindowInsets;
import android.view.WindowManager;
import android.widget.ArrayAdapter;
import android.widget.Button;
import android.widget.EditText;
import android.widget.LinearLayout;
import android.widget.ProgressBar;
import android.widget.ScrollView;
import android.widget.Spinner;
import android.widget.TextView;
import android.widget.Toast;
import java.io.IOException;
import java.math.BigDecimal;
import java.text.NumberFormat;
import java.time.Instant;
import java.time.ZoneId;
import java.time.format.DateTimeFormatter;
import java.time.format.FormatStyle;
import java.util.ArrayList;
import java.util.Currency;
import java.util.List;
import java.util.UUID;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.function.Consumer;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

public final class MainActivity extends Activity {
  private static final int PAPER = 0xfff5f2e9;
  private static final int INK = 0xff203d32;
  private static final int MUTED = 0xff516359;
  private static final int GOLD = 0xffe6be67;
  private static final int WHITE = 0xfffffdf7;
  private static final int ERROR = 0xff9c3025;
  private static final int SELECT_PHOTO = 12;
  private static final int PAGE_SIZE = 50;
  private final ExecutorService worker = Executors.newSingleThreadExecutor();
  private LinearLayout root;
  private LinearLayout content;
  private TextView message;
  private ProgressBar progress;
  private StoreApi api;
  private boolean busy;
  private boolean catalogTab;
  private boolean archived;
  private int offset;
  private Uri selectedPhoto;
  private boolean useDefaultPhoto;
  private Button photoButton;
  private AlertDialog activeForm;

  @Override
  public void onCreate(Bundle state) {
    super.onCreate(state);
    getWindow().addFlags(WindowManager.LayoutParams.FLAG_SECURE);
    getWindow().setSoftInputMode(WindowManager.LayoutParams.SOFT_INPUT_ADJUST_RESIZE);
    showLogin("");
  }

  @Override
  protected void onDestroy() {
    worker.shutdownNow();
    super.onDestroy();
  }

  private void scaffold(boolean signedIn) {
    root = column();
    root.setBackgroundColor(INK);
    root.setOnApplyWindowInsetsListener(
        (view, insets) -> {
          if (Build.VERSION.SDK_INT >= 30) {
            android.graphics.Insets padding =
                insets.getInsets(
                    WindowInsets.Type.systemBars() | WindowInsets.Type.displayCutout());
            int keyboard = insets.getInsets(WindowInsets.Type.ime()).bottom;
            view.setPadding(
                padding.left, padding.top, padding.right, Math.max(padding.bottom, keyboard));
          }
          return insets;
        });
    LinearLayout brand = column();
    brand.setPadding(dp(21), dp(18), dp(21), dp(15));
    brand.addView(text("GOODDAY MARKET", 12, GOLD, true));
    brand.addView(text("Staff dashboard", 27, WHITE, true));
    if (signedIn) {
      LinearLayout tabs = row(brand);
      button(tabs, "Orders", !catalogTab, () -> loadOrders(0));
      button(tabs, "Catalog", catalogTab, this::loadCatalog);
      button(tabs, "Sign out", false, () -> showLogin("Signed out."));
    }
    root.addView(brand);
    LinearLayout body = column();
    body.setBackgroundColor(PAPER);
    message = text("", 14, ERROR, false);
    message.setAccessibilityLiveRegion(View.ACCESSIBILITY_LIVE_REGION_POLITE);
    message.setPadding(dp(21), dp(8), dp(21), dp(8));
    message.setVisibility(View.GONE);
    body.addView(message);
    progress = new ProgressBar(this, null, android.R.attr.progressBarStyleHorizontal);
    progress.setIndeterminate(true);
    progress.setVisibility(View.GONE);
    body.addView(progress);
    ScrollView scroll = new ScrollView(this);
    scroll.setFillViewport(true);
    content = column();
    content.setPadding(dp(20), dp(21), dp(20), dp(24));
    scroll.addView(content);
    body.addView(scroll, new LinearLayout.LayoutParams(-1, 0, 1));
    root.addView(body, new LinearLayout.LayoutParams(-1, 0, 1));
    setContentView(root);
    root.requestApplyInsets();
  }

  private void showLogin(String notice) {
    if (activeForm != null) activeForm.dismiss();
    api = null;
    catalogTab = false;
    archived = false;
    offset = 0;
    scaffold(false);
    LinearLayout card = card();
    card.addView(text("Connect to your store", 24, INK, true));
    card.addView(
        text(
            "Use the website address and staff key for your Goodday Market store.",
            16,
            MUTED,
            false));
    EditText address =
        field(
            card,
            "Store address",
            512,
            InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_VARIATION_URI,
            getPreferences(MODE_PRIVATE).getString("store_address", ""));
    address.setHint("https://your-store.example");
    EditText key =
        field(
            card,
            "Staff access key",
            256,
            InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_VARIATION_PASSWORD,
            "");
    button(
        card,
        "Sign in",
        true,
        () -> {
          try {
            StoreApi candidate = new StoreApi(value(address), value(key));
            run(
                () -> candidate.get("orders?offset=0"),
                response -> {
                  if (response.optJSONArray("orders") == null) {
                    setMessage("The address did not return a staff orders list.");
                    return;
                  }
                  getPreferences(MODE_PRIVATE)
                      .edit()
                      .putString("store_address", candidate.address())
                      .apply();
                  key.setText("");
                  api = candidate;
                  showOrders(response);
                });
          } catch (IllegalArgumentException error) {
            setMessage(error.getMessage());
          }
        });
    setMessage(notice);
  }

  private void loadOrders(int page) {
    StoreApi current = api;
    run(
        () -> current.get("orders?offset=" + page),
        response -> {
          offset = page;
          showOrders(response);
        });
  }

  private void showOrders(JSONObject response) {
    catalogTab = false;
    scaffold(true);
    content.addView(text("Pickup orders", 28, INK, true));
    button(content, "Refresh orders", false, () -> loadOrders(0));
    JSONArray orders = response.optJSONArray("orders");
    if (orders == null || orders.length() == 0) {
      content.addView(text("No pickup orders on this page.", 16, MUTED, false));
    } else {
      for (int i = 0; i < orders.length(); i++) showOrder(orders.optJSONObject(i));
    }
    LinearLayout pages = row(content);
    if (offset > 0) button(pages, "Previous", false, () -> loadOrders(offset - PAGE_SIZE));
    if (response.optBoolean("hasMore"))
      button(pages, "More orders", false, () -> loadOrders(offset + PAGE_SIZE));
  }

  private void showOrder(JSONObject order) {
    LinearLayout details = card();
    details.addView(text(order.optString("status"), 13, INK, true));
    details.addView(text(order.optString("name"), 21, INK, true));
    String phone = order.optString("phone");
    details.addView(
        text(phone + "  ·  " + timestamp(order.optString("createdAt")), 15, MUTED, false));
    details.addView(text("Order " + order.optString("id"), 12, MUTED, false));
    JSONArray items = order.optJSONArray("items");
    if (items != null) {
      for (int i = 0; i < items.length(); i++) {
        JSONObject item = items.optJSONObject(i);
        details.addView(
            text(item.optInt("quantity") + " × " + item.optString("name"), 16, INK, false));
      }
    }
    details.addView(
        text(
            money(order.optLong("total"), order.optString("currency"))
                + " · "
                + order.optString("pickup"),
            16,
            INK,
            true));
    JSONArray next = order.optJSONArray("next");
    if (next == null || next.length() == 0) return;
    LinearLayout actions = row(details);
    for (int i = 0; i < next.length(); i++) {
      String status = next.optString(i);
      String label;
      switch (status) {
        case "Ready":
          label = "Mark ready";
          break;
        case "Completed":
          label = "Complete";
          break;
        case "Cancelled":
          label = "Cancel order";
          break;
        default:
          continue;
      }
      button(
          actions,
          label,
          !status.equals("Cancelled"),
          () -> {
            Runnable update =
                () ->
                    save(
                        "orders/" + order.optString("id"),
                        "PATCH",
                        json("status", status),
                        () -> loadOrders(offset));
            if (status.equals("Cancelled"))
              confirm(
                  "Cancel this order?",
                  "The reserved quantities will return to available stock.",
                  "Cancel order",
                  update);
            else update.run();
          });
    }
  }

  private void loadCatalog() {
    StoreApi current = api;
    run(() -> current.get("catalog?includeArchived=1"), this::showCatalog);
  }

  private void showCatalog(JSONObject data) {
    catalogTab = true;
    scaffold(true);
    content.addView(text("Store catalog", 28, INK, true));
    JSONArray categories = data.optJSONArray("categories");
    if (categories == null) {
      setMessage("Update the storefront backend to manage catalog listings from this app.");
      return;
    }
    String currency = data.optString("currency");
    LinearLayout actions = row(content);
    button(actions, "Add item", true, () -> editListing(null, categories, currency));
    button(actions, "New category", false, this::newCategory);
    LinearLayout filters = row(content);
    button(
        filters,
        "Live listings",
        !archived,
        () -> {
          archived = false;
          showCatalog(data);
        });
    button(
        filters,
        "Archived",
        archived,
        () -> {
          archived = true;
          showCatalog(data);
        });
    button(filters, "Refresh", false, this::loadCatalog);
    content.addView(
        text(
            categories.length() + (categories.length() == 1 ? " category" : " categories"),
            14,
            MUTED,
            true));
    List<String> categoryNames = new ArrayList<>();
    for (int i = 0; i < categories.length(); i++) categoryNames.add(categories.optString(i));
    content.addView(text(String.join(" · ", categoryNames), 15, MUTED, false));
    JSONArray products = data.optJSONArray("products");
    int shown = 0;
    for (int i = 0; products != null && i < products.length(); i++) {
      JSONObject product = products.optJSONObject(i);
      if ((product.optInt("active") == 0) != archived) continue;
      shown++;
      LinearLayout item = card();
      item.addView(text(product.optString("category"), 13, MUTED, true));
      item.addView(text(product.optString("name"), 21, INK, true));
      item.addView(
          text(
              money(product.optLong("priceMinor"), currency) + " · " + product.optString("unit"),
              16,
              INK,
              false));
      item.addView(text(product.optInt("stock") + " available", 15, MUTED, false));
      LinearLayout controls = row(item);
      button(controls, "Edit", true, () -> editListing(product, categories, currency));
      button(controls, "Stock", false, () -> editStock(product));
      String label = archived ? "Restore" : "Archive";
      int active = archived ? 1 : 0;
      button(
          controls,
          label,
          false,
          () ->
              confirm(
                  label + " this item?",
                  active == 1
                      ? "Customers will see it in the storefront again."
                      : "Customers will no longer see it. Past orders stay on file.",
                  label,
                  () ->
                      save(
                          "catalog/" + product.optString("id"),
                          "PATCH",
                          json("active", active, "revision", product.optInt("revision")),
                          this::loadCatalog)));
    }
    if (shown == 0)
      content.addView(
          text(archived ? "No archived items." : "No live listings.", 16, MUTED, false));
  }

  private void newCategory() {
    LinearLayout form = dialogForm();
    EditText field =
        field(
            form,
            "Category name",
            52,
            InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_FLAG_CAP_WORDS,
            "");
    AlertDialog dialog = formDialog("New category", "Create category", form);
    dialog
        .getButton(AlertDialog.BUTTON_POSITIVE)
        .setOnClickListener(
            view -> {
              if (value(field).isEmpty()) {
                field.setError("Enter a category name.");
                return;
              }
              save(
                  "categories",
                  "POST",
                  json("name", value(field)),
                  () -> {
                    dialog.dismiss();
                    loadCatalog();
                  });
            });
  }

  private void editStock(JSONObject product) {
    LinearLayout form = dialogForm();
    EditText field =
        field(
            form,
            "Quantity available for new orders",
            7,
            InputType.TYPE_CLASS_NUMBER,
            product.optString("stock"));
    AlertDialog dialog = formDialog("Update stock", "Save stock", form);
    dialog
        .getButton(AlertDialog.BUTTON_POSITIVE)
        .setOnClickListener(
            view -> {
              try {
                int stock = Integer.parseInt(value(field));
                if (stock < 0 || stock > 1000000) throw new NumberFormatException();
                save(
                    "stock/" + product.optString("id"),
                    "PATCH",
                    json("quantity", stock, "expected", product.optInt("stock")),
                    () -> {
                      dialog.dismiss();
                      loadCatalog();
                    });
              } catch (NumberFormatException error) {
                field.setError("Enter a whole number from 0 to 1,000,000.");
              }
            });
  }

  private void editListing(JSONObject product, JSONArray categories, String code) {
    if (categories.length() == 0) {
      Toast.makeText(this, "Create a category first.", Toast.LENGTH_LONG).show();
      return;
    }
    boolean create = product == null;
    LinearLayout form = dialogForm();
    int plain = InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_FLAG_CAP_SENTENCES;
    EditText name = field(form, "Item name", 120, plain, create ? "" : product.optString("name"));
    form.addView(text("Category", 15, INK, true));
    Spinner category = new Spinner(this);
    category.setContentDescription("Category");
    List<String> choices = new ArrayList<>();
    for (int i = 0; i < categories.length(); i++) choices.add(categories.optString(i));
    ArrayAdapter<String> options =
        new ArrayAdapter<>(this, android.R.layout.simple_spinner_item, choices);
    options.setDropDownViewResource(android.R.layout.simple_spinner_dropdown_item);
    category.setAdapter(options);
    if (!create) category.setSelection(Math.max(0, choices.indexOf(product.optString("category"))));
    form.addView(category);
    EditText unit =
        field(form, "Unit or pack size", 80, plain, create ? "" : product.optString("unit"));
    unit.setHint("e.g. 500 g");
    int scale = currencyScale(code);
    EditText price =
        field(
            form,
            "Price (" + code + ")",
            14,
            InputType.TYPE_CLASS_NUMBER | InputType.TYPE_NUMBER_FLAG_DECIMAL,
            create ? "" : BigDecimal.valueOf(product.optLong("priceMinor"), scale).toPlainString());
    EditText stock =
        create ? field(form, "Opening stock", 7, InputType.TYPE_CLASS_NUMBER, "0") : null;

    selectedPhoto = null;
    useDefaultPhoto = false;
    photoButton =
        button(
            form,
            create ? "Choose photo (optional)" : "Change photo",
            false,
            () -> {
              Intent picker = new Intent(Intent.ACTION_OPEN_DOCUMENT);
              picker.addCategory(Intent.CATEGORY_OPENABLE);
              picker.setType("image/*");
              startActivityForResult(picker, SELECT_PHOTO);
            });
    if (!create)
      button(
          form,
          "Use default photo",
          false,
          () -> {
            useDefaultPhoto = true;
            selectedPhoto = null;
            photoButton.setText("Default photo selected");
          });

    String id = create ? "item-" + UUID.randomUUID() : product.optString("id");
    AlertDialog dialog = formDialog(create ? "Add item" : "Edit item", "Save item", form);
    Button submit = dialog.getButton(AlertDialog.BUTTON_POSITIVE);
    submit.setOnClickListener(
        view -> {
          if (busy) return;
          if (value(name).isEmpty()) {
            name.setError("Enter an item name.");
            return;
          }
          if (value(unit).isEmpty()) {
            unit.setError("Enter a unit or pack size.");
            return;
          }
          int minor;
          try {
            minor =
                new BigDecimal(value(price).replace(',', '.'))
                    .movePointRight(scale)
                    .intValueExact();
            if (minor < 1 || minor > 10000000) throw new ArithmeticException();
          } catch (NumberFormatException | ArithmeticException error) {
            price.setError("Enter a valid price with up to " + scale + " decimal places.");
            return;
          }
          JSONObject body =
              json(
                  "id",
                  id,
                  "name",
                  value(name),
                  "category",
                  category.getSelectedItem(),
                  "unit",
                  value(unit),
                  "priceMinor",
                  minor);
          if (create) {
            try {
              int opening = Integer.parseInt(value(stock));
              if (opening < 0 || opening > 1000000) throw new NumberFormatException();
              put(body, "stock", opening);
            } catch (NumberFormatException error) {
              stock.setError("Enter a whole number from 0 to 1,000,000.");
              return;
            }
          } else {
            put(body, "revision", product.optInt("revision"));
          }
          final Uri photo = selectedPhoto;
          if (useDefaultPhoto) put(body, "photo", JSONObject.NULL);
          StoreApi current = api;
          run(
              () -> {
                if (photo != null) {
                  try {
                    put(body, "photo", ListingPhoto.encode(getContentResolver(), photo));
                  } catch (IOException | IllegalArgumentException error) {
                    throw new IllegalArgumentException(
                        "Could not read the photo. Choose another image.");
                  }
                }
                return current.request(
                    create ? "catalog" : "catalog/" + id, create ? "POST" : "PATCH", body);
              },
              response -> {
                dialog.dismiss();
                archived = response.optInt("active") == 0;
                loadCatalog();
              });
        });
  }

  @Override
  protected void onActivityResult(int requestCode, int result, Intent data) {
    super.onActivityResult(requestCode, result, data);
    if (requestCode == SELECT_PHOTO && result == RESULT_OK && data != null && photoButton != null) {
      selectedPhoto = data.getData();
      useDefaultPhoto = false;
      photoButton.setText("Photo selected · change");
    }
  }

  private void save(String path, String method, JSONObject body, Runnable after) {
    StoreApi current = api;
    run(() -> current.request(path, method, body), response -> after.run());
  }

  private interface Work {
    JSONObject perform() throws Exception;
  }

  private void run(Work work, Consumer<JSONObject> success) {
    if (busy || isDestroyed()) return;
    busy = true;
    setMessage("");
    progress.setVisibility(View.VISIBLE);
    worker.execute(
        () -> {
          try {
            JSONObject result = work.perform();
            runOnUiThread(
                () -> {
                  if (isDestroyed()) return;
                  endRequest();
                  success.accept(result);
                });
          } catch (Exception error) {
            runOnUiThread(
                () -> {
                  if (isDestroyed()) return;
                  endRequest();
                  String explanation =
                      "Could not reach the store. Check the address or connection and try again.";
                  if (error instanceof StoreApi.ApiError
                      || error instanceof IllegalArgumentException)
                    explanation = error.getMessage();
                  if (error instanceof StoreApi.ApiError
                      && ((StoreApi.ApiError) error).status == 401
                      && api != null) {
                    showLogin(explanation);
                  } else {
                    setMessage(explanation);
                    Toast.makeText(this, explanation, Toast.LENGTH_LONG).show();
                  }
                });
          }
        });
  }

  private void endRequest() {
    busy = false;
    progress.setVisibility(View.GONE);
  }

  private void setMessage(String notice) {
    message.setText(notice);
    message.setVisibility(notice.isEmpty() ? View.GONE : View.VISIBLE);
  }

  private int dp(int amount) {
    return Math.round(getResources().getDisplayMetrics().density * amount);
  }

  private TextView text(String copy, int size, int color, boolean strong) {
    TextView view = new TextView(this);
    view.setText(copy);
    view.setTextSize(size);
    view.setTextColor(color);
    if (strong) view.setTypeface(null, Typeface.BOLD);
    view.setPadding(0, dp(3), 0, dp(3));
    return view;
  }

  private LinearLayout column() {
    LinearLayout layout = new LinearLayout(this);
    layout.setOrientation(LinearLayout.VERTICAL);
    return layout;
  }

  private LinearLayout row(LinearLayout parent) {
    LinearLayout layout = new LinearLayout(this);
    parent.addView(layout);
    return layout;
  }

  private LinearLayout card() {
    LinearLayout layout = column();
    layout.setPadding(dp(16), dp(14), dp(16), dp(14));
    GradientDrawable background = new GradientDrawable();
    background.setColor(WHITE);
    background.setCornerRadius(dp(14));
    background.setStroke(dp(1), 0xffe2e1d3);
    layout.setBackground(background);
    LinearLayout.LayoutParams position = new LinearLayout.LayoutParams(-1, -2);
    position.setMargins(0, dp(10), 0, dp(4));
    content.addView(layout, position);
    return layout;
  }

  private Button button(LinearLayout parent, String label, boolean primary, Runnable action) {
    Button control = new Button(this);
    control.setText(label);
    control.setAllCaps(false);
    control.setTextSize(14);
    control.setTextColor(INK);
    control.setBackgroundTintList(ColorStateList.valueOf(primary ? GOLD : 0xffe9ece0));
    control.setMinHeight(dp(48));
    control.setMinWidth(0);
    control.setOnClickListener(
        view -> {
          if (!busy) action.run();
        });
    if (parent.getOrientation() == LinearLayout.HORIZONTAL)
      parent.addView(control, new LinearLayout.LayoutParams(0, -2, 1));
    else parent.addView(control, new LinearLayout.LayoutParams(-1, -2));
    return control;
  }

  private EditText field(LinearLayout parent, String label, int max, int type, String initial) {
    EditText edit = new EditText(this);
    edit.setId(View.generateViewId());
    TextView caption = text(label, 15, INK, true);
    caption.setLabelFor(edit.getId());
    parent.addView(caption);
    edit.setInputType(type);
    edit.setSingleLine(true);
    edit.setFilters(new InputFilter[] {new InputFilter.LengthFilter(max)});
    edit.setText(initial);
    edit.setTextSize(16);
    parent.addView(edit, new LinearLayout.LayoutParams(-1, -2));
    return edit;
  }

  private LinearLayout dialogForm() {
    LinearLayout layout = column();
    layout.setPadding(dp(24), dp(12), dp(24), dp(8));
    return layout;
  }

  private AlertDialog formDialog(String title, String save, LinearLayout form) {
    ScrollView scroll = new ScrollView(this);
    scroll.addView(form);
    AlertDialog dialog =
        new AlertDialog.Builder(this)
            .setTitle(title)
            .setView(scroll)
            .setNegativeButton("Close", null)
            .setPositiveButton(save, null)
            .create();
    dialog.getWindow().addFlags(WindowManager.LayoutParams.FLAG_SECURE);
    dialog.setOnDismissListener(
        ignored -> {
          activeForm = null;
          photoButton = null;
          selectedPhoto = null;
        });
    activeForm = dialog;
    dialog.show();
    dialog
        .getWindow()
        .setSoftInputMode(
            WindowManager.LayoutParams.SOFT_INPUT_STATE_ALWAYS_HIDDEN
                | WindowManager.LayoutParams.SOFT_INPUT_ADJUST_RESIZE);
    return dialog;
  }

  private void confirm(String title, String note, String label, Runnable action) {
    new AlertDialog.Builder(this)
        .setTitle(title)
        .setMessage(note)
        .setNegativeButton("Back", null)
        .setPositiveButton(label, (dialog, which) -> action.run())
        .show();
  }

  private static String value(EditText field) {
    return field.getText().toString().trim();
  }

  private static JSONObject json(Object... pairs) {
    JSONObject body = new JSONObject();
    for (int i = 0; i < pairs.length; i += 2) put(body, (String) pairs[i], pairs[i + 1]);
    return body;
  }

  private static void put(JSONObject body, String key, Object value) {
    try {
      body.put(key, value);
    } catch (JSONException error) {
      throw new IllegalArgumentException("Invalid field value.", error);
    }
  }

  private static Currency currency(String code) {
    try {
      return Currency.getInstance(code);
    } catch (IllegalArgumentException error) {
      return null;
    }
  }

  private static int currencyScale(String code) {
    Currency unit = currency(code);
    return unit == null ? 2 : Math.max(0, unit.getDefaultFractionDigits());
  }

  private static String money(long minor, String code) {
    BigDecimal amount = BigDecimal.valueOf(minor, currencyScale(code));
    Currency unit = currency(code);
    if (unit == null) return code + " " + amount.toPlainString();
    NumberFormat format = NumberFormat.getCurrencyInstance();
    format.setCurrency(unit);
    format.setMinimumFractionDigits(currencyScale(code));
    format.setMaximumFractionDigits(currencyScale(code));
    return format.format(amount);
  }

  private static String timestamp(String iso) {
    try {
      return DateTimeFormatter.ofLocalizedDateTime(FormatStyle.MEDIUM, FormatStyle.SHORT)
          .withZone(ZoneId.systemDefault())
          .format(Instant.parse(iso));
    } catch (java.time.DateTimeException error) {
      return iso;
    }
  }
}
