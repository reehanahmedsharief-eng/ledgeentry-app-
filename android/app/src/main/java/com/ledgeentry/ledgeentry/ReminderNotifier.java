package com.ledgeentry.ledgeentry;

import android.Manifest;
import android.app.AlarmManager;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.graphics.Bitmap;
import android.graphics.Canvas;
import android.graphics.Color;
import android.graphics.drawable.BitmapDrawable;
import android.graphics.drawable.Drawable;
import android.os.Build;
import android.provider.Settings;
import android.util.Log;

import androidx.core.app.NotificationCompat;
import androidx.core.app.NotificationManagerCompat;
import androidx.core.content.ContextCompat;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;

import java.util.Calendar;
import java.util.HashSet;
import java.util.Set;

@CapacitorPlugin(
    name = "ReminderNotifier",
    permissions = {
        @Permission(alias = "notifications", strings = {Manifest.permission.POST_NOTIFICATIONS})
    })
public class ReminderNotifier extends Plugin {
  public static final String CHANNEL_ID = "ledgerentry_reminders";

  /** Render the app's (possibly adaptive) launcher icon into a bitmap for notifications. */
  public static Bitmap getAppIconBitmap(Context ctx) {
    try {
      Drawable d = ctx.getPackageManager().getApplicationIcon(ctx.getPackageName());
      if (d instanceof BitmapDrawable) return ((BitmapDrawable) d).getBitmap();
      int w = d.getIntrinsicWidth() > 0 ? d.getIntrinsicWidth() : 96;
      int h = d.getIntrinsicHeight() > 0 ? d.getIntrinsicHeight() : 96;
      Bitmap bmp = Bitmap.createBitmap(w, h, Bitmap.Config.ARGB_8888);
      Canvas canvas = new Canvas(bmp);
      d.setBounds(0, 0, w, h);
      d.draw(canvas);
      return bmp;
    } catch (Exception ex) {
      return null;
    }
  }
  private static final String SCHEDULE_PREFS = "ledgeentry_scheduled_alarms";
  private static final String KEY_IDS = "ids";
  private static final long DAY = 24L * 60 * 60 * 1000;

  public static void ensureChannel(Context ctx) {
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
      NotificationManager nm = ctx.getSystemService(NotificationManager.class);
      if (nm == null) return;
      if (nm.getNotificationChannel(CHANNEL_ID) == null) {
        NotificationChannel ch = new NotificationChannel(CHANNEL_ID, "Reminders",
            NotificationManager.IMPORTANCE_HIGH);
        ch.setDescription("Payments, bills and task reminders");
        ch.enableVibration(true);
        nm.createNotificationChannel(ch);
      }
    }
  }

  /* ---------- helpers ---------- */

  private boolean runtimeGranted() {
    return Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU
        || ContextCompat.checkSelfPermission(getContext(), Manifest.permission.POST_NOTIFICATIONS)
            == PackageManager.PERMISSION_GRANTED;
  }

  private boolean notificationsEnabled() {
    try {
      return NotificationManagerCompat.from(getContext()).areNotificationsEnabled();
    } catch (Exception ex) {
      return true;
    }
  }

  private boolean channelEnabled() {
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
      NotificationManager nm = getContext().getSystemService(NotificationManager.class);
      if (nm != null) {
        NotificationChannel ch = nm.getNotificationChannel(CHANNEL_ID);
        if (ch != null && ch.getImportance() == NotificationManager.IMPORTANCE_NONE) return false;
      }
    }
    return true;
  }

  /** null when notifications can be shown, otherwise the reason they are blocked. */
  private String blockedReason() {
    if (!runtimeGranted()) return "permission";
    if (!notificationsEnabled()) return "disabled";
    if (!channelEnabled()) return "channel";
    return null;
  }

  private JSObject state() {
    String reason = blockedReason();
    JSObject res = new JSObject()
        .put("granted", reason == null)
        .put("permission", runtimeGranted())
        .put("enabled", notificationsEnabled())
        .put("channel", channelEnabled());
    if (reason != null) res.put("reason", reason);
    return res;
  }

  /* ---------- permissions ---------- */

  @PluginMethod
  public void requestPermission(PluginCall call) {
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU || runtimeGranted()) {
      call.resolve(state());
      return;
    }
    requestPermissionForAlias("notifications", call, "requestPermissionCallback");
  }

  @PermissionCallback
  private void requestPermissionCallback(PluginCall call) {
    if (call == null) return;
    call.resolve(state());
  }

  @PluginMethod
  public void checkPermission(PluginCall call) {
    call.resolve(state());
  }

  @PluginMethod
  public void openAppSettings(PluginCall call) {
    try {
      Intent intent;
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O && runtimeGranted() && notificationsEnabled() && !channelEnabled()) {
        intent = new Intent(Settings.ACTION_CHANNEL_NOTIFICATION_SETTINGS);
        intent.putExtra(Settings.EXTRA_APP_PACKAGE, getContext().getPackageName());
        intent.putExtra(Settings.EXTRA_CHANNEL_ID, CHANNEL_ID);
      } else {
        intent = new Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS);
        intent.putExtra(Settings.EXTRA_APP_PACKAGE, getContext().getPackageName());
      }
      intent.setFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
      getContext().startActivity(intent);
      call.resolve(new JSObject().put("opened", true));
    } catch (Exception ex) {
      try {
        Intent intent = new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS);
        intent.setData(android.net.Uri.fromParts("package", getContext().getPackageName(), null));
        intent.setFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        getContext().startActivity(intent);
        call.resolve(new JSObject().put("opened", true));
      } catch (Exception ex2) {
        Log.e("ReminderNotifier", "openAppSettings failed", ex2);
        call.resolve(new JSObject().put("opened", false));
      }
    }
  }

  /* ---------- immediate notification (permission / welcome test) ---------- */

  @PluginMethod
  public void notify(PluginCall call) {
    String title = call.getString("title", "LedgeEntry");
    String note = call.getString("note", "");
    String reason = blockedReason();
    if (reason != null) {
      Log.w("ReminderNotifier", "notify blocked: " + reason);
      call.resolve(new JSObject().put("shown", false).put("reason", reason));
      return;
    }
    try {
      ensureChannel(getContext());
      // single logo only: small icon (app logo shape), no separate large icon

      NotificationCompat.Builder b = new NotificationCompat.Builder(getContext(), CHANNEL_ID)
          .setSmallIcon(R.mipmap.ic_launcher)
          .setContentTitle(title)
          .setContentText(note)
          .setStyle(new NotificationCompat.BigTextStyle().bigText(note))
          .setColor(Color.parseColor("#6C7CE0"))
          .setPriority(NotificationCompat.PRIORITY_HIGH)
          .setCategory(NotificationCompat.CATEGORY_REMINDER)
          .setAutoCancel(true);
      // single logo only

      Intent open = getContext().getPackageManager().getLaunchIntentForPackage(getContext().getPackageName());
      if (open != null) {
        PendingIntent pi = PendingIntent.getActivity(getContext(), 9001, open,
            PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
        b.setContentIntent(pi);
      }

      int nid = (int) (System.currentTimeMillis() & 0x7fffffff);
      NotificationManagerCompat.from(getContext()).notify(nid, b.build());
      call.resolve(new JSObject().put("shown", true));
    } catch (Exception ex) {
      Log.e("ReminderNotifier", "notify failed", ex);
      call.resolve(new JSObject().put("shown", false).put("reason", "error"));
    }
  }

  /* ---------- scheduled reminders ---------- */

  @PluginMethod
  public void schedule(PluginCall call) {
    String reason = blockedReason();
    if (reason != null) {
      if ("permission".equals(reason) && Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
        requestPermissionForAlias("notifications", call, "notificationsPermCallback");
        return;
      }
      call.resolve(new JSObject().put("scheduled", false).put("granted", false).put("reason", reason));
      return;
    }
    doSchedule(call);
  }

  @PermissionCallback
  private void notificationsPermCallback(PluginCall call) {
    if (call == null) return;
    String reason = blockedReason();
    if (reason != null) {
      call.resolve(new JSObject().put("scheduled", false).put("granted", false).put("reason", reason));
      return;
    }
    doSchedule(call);
  }

  @PluginMethod
  public void cancelAll(PluginCall call) {
    try {
      for (String id : scheduledIds()) cancelId(id);
      getContext().getSharedPreferences(SCHEDULE_PREFS, Context.MODE_PRIVATE).edit().remove(KEY_IDS).apply();
      NotificationManagerCompat.from(getContext()).cancelAll();
      call.resolve(new JSObject().put("cancelled", true));
    } catch (Exception ex) {
      Log.e("ReminderNotifier", "cancelAll failed", ex);
      call.resolve(new JSObject().put("cancelled", false));
    }
  }

  @PluginMethod
  public void cancel(PluginCall call) {
    String id = call.getString("id", "0");
    try {
      cancelId(id);
      forgetId(id);
      call.resolve(new JSObject().put("cancelled", true));
    } catch (Exception ex) {
      call.resolve(new JSObject().put("cancelled", false));
    }
  }

  private void doSchedule(PluginCall call) {
    String id = call.getString("id", "0");
    String title = call.getString("title", "Reminder");
    String note = call.getString("note", "");
    String dateStr = call.getString("date", "");
    String timeStr = call.getString("time", "09:00");
    String repeat = call.getString("repeat", "none");
    try {
      ensureChannel(getContext());
      int idInt = id.hashCode();
      String[] d = dateStr.split("-");
      String[] t = timeStr.split(":");
      Calendar due = Calendar.getInstance();
      due.set(Integer.parseInt(d[0]), Integer.parseInt(d[1]) - 1, Integer.parseInt(d[2]),
          Integer.parseInt(t[0]), Integer.parseInt(t[1]), 0);
      long dueMs = due.getTimeInMillis();
      long now = System.currentTimeMillis();
      Log.d("ReminderNotifier", "schedule id=" + id + " dueMs=" + dueMs + " now=" + now + " repeat=" + repeat);
      AlarmManager am = getContext().getSystemService(AlarmManager.class);
      boolean exact = true;
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S && !am.canScheduleExactAlarms()) exact = false;
      long interval = 0;
      if ("daily".equals(repeat)) interval = DAY;
      else if ("weekly".equals(repeat)) interval = 7 * DAY;
      else if ("monthly".equals(repeat)) interval = 30 * DAY;
      if (dueMs > now) {
        PendingIntent pi = alarm(idInt, 0, title + " - due now", note, dueMs);
        if (interval > 0) {
          am.setRepeating(AlarmManager.RTC_WAKEUP, dueMs, interval, pi);
        } else {
          set(am, exact, dueMs, pi);
        }
        rememberId(id);
      }
      long pre = dueMs - DAY;
      if (pre > now) {
        set(am, exact, pre, alarm(idInt, 1, title + " - due tomorrow", note, dueMs));
        rememberId(id);
      }
      Log.d("ReminderNotifier", "scheduled=true");
      call.resolve(new JSObject().put("scheduled", true).put("granted", true));
    } catch (Exception ex) {
      Log.e("ReminderNotifier", "schedule failed", ex);
      call.resolve(new JSObject().put("scheduled", false).put("granted", true).put("reason", "error"));
    }
  }

  private void set(AlarmManager am, boolean exact, long at, PendingIntent pi) {
    if (exact) {
      am.setExactAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, at, pi);
    } else {
      am.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, at, pi);
    }
  }

  private PendingIntent alarm(int id, int which, String title, String note, long dueMs) {
    Intent i = new Intent(getContext(), ReminderReceiver.class);
    i.putExtra("TITLE", title);
    i.putExtra("NOTE", note);
    i.putExtra("DUE", dueMs);
    return PendingIntent.getBroadcast(getContext(), id * 10 + which, i,
        PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
  }

  private void cancelId(String id) {
    int idInt = id.hashCode();
    AlarmManager am = getContext().getSystemService(AlarmManager.class);
    am.cancel(alarm(idInt, 0, "", "", 0));
    am.cancel(alarm(idInt, 1, "", "", 0));
  }

  private Set<String> scheduledIds() {
    SharedPreferences sp = getContext().getSharedPreferences(SCHEDULE_PREFS, Context.MODE_PRIVATE);
    return new HashSet<>(sp.getStringSet(KEY_IDS, new HashSet<>()));
  }

  private void rememberId(String id) {
    Set<String> ids = scheduledIds();
    ids.add(id);
    getContext().getSharedPreferences(SCHEDULE_PREFS, Context.MODE_PRIVATE)
        .edit().putStringSet(KEY_IDS, ids).apply();
  }

  private void forgetId(String id) {
    Set<String> ids = scheduledIds();
    ids.remove(id);
    getContext().getSharedPreferences(SCHEDULE_PREFS, Context.MODE_PRIVATE)
        .edit().putStringSet(KEY_IDS, ids).apply();
  }

  /* ---------- in-app guide notifications ---------- */

  @PluginMethod
  public void setGuideState(PluginCall call) {
    boolean enabled = call.getBoolean("enabled", false);
    String name = call.getString("name", "your guide");
    String tips = call.getString("tips", "");
    if (enabled) GuideReceiver.enable(getContext(), name, tips);
    else GuideReceiver.cancel(getContext());
    call.resolve(new JSObject().put("ok", true));
  }
}
