package com.ledgeentry.ledgeentry;

import android.app.AlarmManager;
import android.app.PendingIntent;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.graphics.Bitmap;
import android.graphics.drawable.BitmapDrawable;
import android.graphics.drawable.Drawable;
import android.os.Build;
import android.util.Log;
import androidx.core.app.NotificationCompat;
import androidx.core.app.NotificationManagerCompat;
import java.util.Random;

public class GuideReceiver extends BroadcastReceiver {
  private static final String PREFS = "ledgeentry_guide";
  private static final long COOLDOWN = 60L * 60 * 1000; // 1 hour
  private static final int REQ = 77777;

  @Override
  public void onReceive(Context context, Intent intent) {
    tryNotify(context);
  }

  public static void tryNotify(Context context) {
    // Guide nudges are disabled; never send notifications when the app is not in use.
  }

  public static void scheduleNext(Context context, long at) {
    // Guide nudges are disabled.
  }

  public static void cancel(Context context) {
    try {
      AlarmManager am = (AlarmManager) context.getSystemService(Context.ALARM_SERVICE);
      Intent i = new Intent(context, GuideReceiver.class);
      PendingIntent pi = PendingIntent.getBroadcast(context, REQ, i, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
      am.cancel(pi);
    } catch (Exception ignored) {
    }
    context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit().putBoolean("enabled", false).apply();
  }

  public static void enable(Context context, String name, String tips) {
    // Guide nudges are disabled; do not schedule any notifications.
    context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit().putBoolean("enabled", false).apply();
  }
}
