package market.goodday.staff;

import android.content.ContentResolver;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.graphics.ImageDecoder;
import android.net.Uri;
import android.os.Build;
import android.util.Base64;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;

final class ListingPhoto {
  private ListingPhoto() {}

  static String encode(ContentResolver resolver, Uri uri) throws IOException {
    Bitmap bitmap;
    if (Build.VERSION.SDK_INT >= 28) {
      bitmap =
          ImageDecoder.decodeBitmap(
              ImageDecoder.createSource(resolver, uri),
              (decoder, info, source) -> {
                int width = info.getSize().getWidth();
                int height = info.getSize().getHeight();
                double scale = Math.min(1, 1000.0 / Math.max(width, height));
                decoder.setTargetSize(
                    Math.max(1, (int) (width * scale)), Math.max(1, (int) (height * scale)));
                decoder.setAllocator(ImageDecoder.ALLOCATOR_SOFTWARE);
              });
    } else {
      BitmapFactory.Options options = new BitmapFactory.Options();
      options.inJustDecodeBounds = true;
      try (InputStream input = resolver.openInputStream(uri)) {
        BitmapFactory.decodeStream(input, null, options);
      }
      options.inJustDecodeBounds = false;
      options.inSampleSize = 1;
      while (Math.max(options.outWidth, options.outHeight) / options.inSampleSize > 1000)
        options.inSampleSize *= 2;
      try (InputStream input = resolver.openInputStream(uri)) {
        bitmap = BitmapFactory.decodeStream(input, null, options);
      }
    }
    if (bitmap == null) throw new IllegalArgumentException("Choose a readable image.");
    try {
      for (int quality : new int[] {85, 65, 45, 25}) {
        ByteArrayOutputStream bytes = new ByteArrayOutputStream();
        if (bitmap.compress(Bitmap.CompressFormat.JPEG, quality, bytes)
            && bytes.size() <= 512 * 1024) {
          return Base64.encodeToString(bytes.toByteArray(), Base64.NO_WRAP);
        }
      }
      throw new IllegalArgumentException("This photo is too large. Choose a smaller image.");
    } finally {
      bitmap.recycle();
    }
  }
}
