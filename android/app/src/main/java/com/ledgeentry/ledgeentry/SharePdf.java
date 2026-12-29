package com.ledgeentry.ledgeentry;

import android.app.Activity;
import android.app.AlertDialog;
import android.content.ComponentName;
import android.content.ContentValues;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.content.pm.ResolveInfo;
import android.net.Uri;
import android.os.Build;
import android.os.Environment;
import android.provider.MediaStore;
import android.util.Base64;
import androidx.core.content.FileProvider;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.File;
import java.io.FileOutputStream;
import java.io.OutputStream;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;

@CapacitorPlugin(name = "SharePdf")
public class SharePdf extends Plugin {

  private byte[] decode(String dataUrl) {
    String b64 = dataUrl.substring(dataUrl.indexOf(",") + 1);
    return Base64.decode(b64, Base64.DEFAULT);
  }

  private File writeCache(String filename, byte[] bytes) throws Exception {
    File dir = new File(getContext().getCacheDir(), "pdf");
    dir.mkdirs();
    File file = new File(dir, filename == null || filename.isEmpty() ? "export" : filename);
    FileOutputStream fos = new FileOutputStream(file);
    fos.write(bytes);
    fos.close();
    return file;
  }

  private String saveToDownloads(String filename, byte[] bytes, String mime) {
    try {
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
        ContentValues cv = new ContentValues();
        cv.put(MediaStore.Downloads.DISPLAY_NAME, filename);
        cv.put(MediaStore.Downloads.MIME_TYPE, mime);
        cv.put(MediaStore.Downloads.IS_PENDING, 1);
        Uri uri = getContext().getContentResolver().insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, cv);
        if (uri == null) return null;
        OutputStream os = getContext().getContentResolver().openOutputStream(uri);
        os.write(bytes);
        os.close();
        cv.clear();
        cv.put(MediaStore.Downloads.IS_PENDING, 0);
        getContext().getContentResolver().update(uri, cv, null, null);
      } else {
        File dir = Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_DOWNLOADS);
        dir.mkdirs();
        File f = new File(dir, filename);
        FileOutputStream fos = new FileOutputStream(f);
        fos.write(bytes);
        fos.close();
      }
      return "Download/" + filename;
    } catch (Exception e) {
      return null;
    }
  }

  @PluginMethod
  public void share(final PluginCall call) {
    final String dataUrl = call.getString("dataUrl");
    final String filename0 = call.getString("filename");
    final String text = call.getString("text") == null ? "" : call.getString("text");
    final String mime = call.getString("mime") == null ? "application/pdf" : call.getString("mime");
    if (dataUrl == null) { call.reject("no data"); return; }
    final Activity act = getActivity();
    if (act == null) { call.reject("no activity"); return; }
    final String filename = (filename0 == null || filename0.isEmpty()) ? "export" : filename0;

    final byte[] bytes;
    final Uri uri;
    try {
      bytes = decode(dataUrl);
      File file = writeCache(filename, bytes);
      uri = FileProvider.getUriForFile(getContext(), getContext().getPackageName() + ".fileprovider", file);
    } catch (Exception ex) {
      call.resolve(new JSObject().put("shared", false).put("error", String.valueOf(ex.getMessage())));
      return;
    }

    act.runOnUiThread(() -> {
      try {
        final PackageManager pm = getContext().getPackageManager();
        Intent probe = new Intent(Intent.ACTION_SEND);
        probe.setType(mime);
        List<ResolveInfo> res = pm.queryIntentActivities(probe, PackageManager.MATCH_DEFAULT_ONLY);
        LinkedHashMap<String, ResolveInfo> uniq = new LinkedHashMap<>();
        for (ResolveInfo ri : res) {
          String pkg = ri.activityInfo.packageName;
          if (pkg.equals(getContext().getPackageName())) continue;
          if (!uniq.containsKey(pkg)) uniq.put(pkg, ri);
        }
        final List<ResolveInfo> targets = new ArrayList<>(uniq.values());
        final String[] labels = new String[targets.size() + 1];
        for (int i = 0; i < targets.size(); i++) {
          CharSequence l = targets.get(i).loadLabel(pm);
          labels[i] = l == null ? targets.get(i).activityInfo.packageName : l.toString();
        }
        labels[targets.size()] = "Save to Downloads";

        AlertDialog.Builder b = new AlertDialog.Builder(act);
        b.setTitle("Share file");
        final boolean[] done = { false };
        b.setItems(labels, (d, which) -> {
          done[0] = true;
          if (which == targets.size()) {
            String p = saveToDownloads(filename, bytes, mime);
            call.resolve(new JSObject().put("shared", p != null).put("saved", p != null).put("path", p));
          } else {
            ResolveInfo ri = targets.get(which);
            Intent send = new Intent(Intent.ACTION_SEND);
            send.setType(mime);
            send.setComponent(new ComponentName(ri.activityInfo.packageName, ri.activityInfo.name));
            send.putExtra(Intent.EXTRA_STREAM, uri);
            if (!text.isEmpty()) send.putExtra(Intent.EXTRA_TEXT, text);
            send.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_ACTIVITY_NEW_TASK);
            try {
              getContext().startActivity(send);
              call.resolve(new JSObject().put("shared", true).put("target", ri.activityInfo.packageName));
            } catch (Exception e) {
              call.resolve(new JSObject().put("shared", false).put("error", String.valueOf(e.getMessage())));
            }
          }
        });
        b.setOnCancelListener(d -> {
          if (!done[0]) call.resolve(new JSObject().put("shared", false).put("canceled", true));
        });
        b.show();
      } catch (Exception e) {
        call.resolve(new JSObject().put("shared", false).put("error", String.valueOf(e.getMessage())));
      }
    });
  }

  @PluginMethod
  public void save(PluginCall call) {
    String dataUrl = call.getString("dataUrl");
    String filename = call.getString("filename");
    String mime = call.getString("mime") == null ? "application/octet-stream" : call.getString("mime");
    if (dataUrl == null) { call.reject("no data"); return; }
    if (filename == null || filename.isEmpty()) filename = "ledgeentry-export";
    String p = saveToDownloads(filename, decode(dataUrl), mime);
    if (p != null) {
      call.resolve(new JSObject().put("saved", true).put("path", p));
    } else {
      call.resolve(new JSObject().put("saved", false));
    }
  }
}
