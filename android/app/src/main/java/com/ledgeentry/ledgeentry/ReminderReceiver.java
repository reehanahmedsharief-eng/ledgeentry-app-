package com.ledgeentry.ledgeentry;

import android.app.Notification;
import android.app.PendingIntent;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.graphics.Color;
import android.util.Log;import androidx.core.app.NotificationCompat;
import androidx.core.app.NotificationManagerCompat;

public class ReminderReceiver extends BroadcastReceiver {
  @Override
  public void onReceive(Context context, Intent intent) {
    Log.d("ReminderReceiver", "received title=" + intent.getStringExtra("TITLE"));
    ReminderNotifier.ensureChannel(context);
    String title = intent.getStringExtra("TITLE");
    String note = intent.getStringExtra("NOTE");
    long due = intent.getLongExtra("DUE", System.currentTimeMillis());
    String when = java.text.DateFormat.getDateTimeInstance(java.text.DateFormat.MEDIUM, java.text.DateFormat.SHORT)
        .format(new java.util.Date(due));

    Intent open = context.getPackageManager().getLaunchIntentForPackage(context.getPackageName());
    PendingIntent pi = PendingIntent.getActivity(context, (int) (due % 100000), open,
        PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);

    Notification n = new NotificationCompat.Builder(context, ReminderNotifier.CHANNEL_ID)
        .setSmallIcon(R.mipmap.ic_launcher)
        .setContentTitle(title == null || title.isEmpty() ? "LedgeEntry reminder" : title)
        .setContentText((note == null || note.isEmpty() ? "" : note + "\n") + "\u23F0 " + when)
        .setStyle(new NotificationCompat.BigTextStyle()
            .bigText((note == null || note.isEmpty() ? "" : note + "\n") + "\u23F0 " + when))
        .setColor(Color.parseColor("#6C7CE0"))
        .setAutoCancel(true)
        .setContentIntent(pi)
        .setPriority(NotificationCompat.PRIORITY_HIGH)
        .build();

    try {
      NotificationManagerCompat.from(context).notify((int) (System.currentTimeMillis() % 100000), n);
    } catch (SecurityException ignored) {
      /* permission missing */
    }
  }
}