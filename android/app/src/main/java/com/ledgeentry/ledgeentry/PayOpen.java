package com.ledgeentry.ledgeentry;

import android.content.Intent;
import android.content.pm.ApplicationInfo;
import android.content.pm.PackageManager;
import android.content.pm.ResolveInfo;
import android.net.Uri;

import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

@CapacitorPlugin(name = "PayOpen")
public class PayOpen extends Plugin {
  /* Common UPI apps. Android 11+ hides other apps unless we ask for them by name,
     so we check these packages directly in addition to the upi:// intent query. */
  private static final String[] KNOWN_PACKAGES = new String[] {
    "com.google.android.apps.nbu.paisa.user",
    "com.phonepe.app",
    "net.one97.paytm",
    "in.org.npci.upiapp",
    "in.amazon.mShop.android.shopping",
    "com.csam.icici.bank.imobile",
    "com.sbi.upi",
    "com.myairtelapp",
    "com.icicibank.pockets",
    "com.snapwork.hdfc",
    "com.enstage.wibmo.hdfc",
    "com.mobikwik_new",
    "com.freecharge.android",
    "com.dreamplug.androidapp",
    "com.upi.axispay",
    "com.samsung.android.spay",
    "com.citrus.citruspay",
    "com.paytmmall",
    "com.lcode.ucoupi",
    "com.euronet.iobupi"
  };

  @PluginMethod
  public void open(PluginCall call) {
    String url = call.getString("url");
    String pkg = call.getString("pkg");
    if (url == null || url.isEmpty()) {
      call.resolve(new JSObject().put("opened", false));
      return;
    }
    try {
      Intent intent = new Intent(Intent.ACTION_VIEW, Uri.parse(url));
      if (pkg != null && !pkg.isEmpty()) intent.setPackage(pkg);
      intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
      if (intent.resolveActivity(getContext().getPackageManager()) != null) {
        getContext().startActivity(intent);
        call.resolve(new JSObject().put("opened", true));
        return;
      }
      if (pkg != null && !pkg.isEmpty()) {
        Intent launch = getContext().getPackageManager().getLaunchIntentForPackage(pkg);
        if (launch != null) {
          launch.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
          getContext().startActivity(launch);
          call.resolve(new JSObject().put("opened", true));
          return;
        }
      }
      call.resolve(new JSObject().put("opened", false));
    } catch (Exception e) {
      call.resolve(new JSObject().put("opened", false));
    }
  }

  @PluginMethod
  public void installed(PluginCall call) {
    JSObject ret = new JSObject();
    JSArray arr = new JSArray();
    PackageManager pm = getContext().getPackageManager();
    LinkedHashMap<String, String> seen = new LinkedHashMap<>();
    int probeCount = 0;
    int knownCount = 0;

    try {
      Intent probe = new Intent(Intent.ACTION_VIEW, Uri.parse("upi://pay"));
      List<ResolveInfo> list = pm.queryIntentActivities(probe, 0);
      for (ResolveInfo ri : list) {
        if (ri.activityInfo == null) continue;
        String pkg = ri.activityInfo.packageName;
        if (pkg == null || pkg.isEmpty() || seen.containsKey(pkg)) continue;
        String name;
        try {
          name = String.valueOf(ri.loadLabel(pm));
        } catch (Exception e) {
          name = pkg;
        }
        seen.put(pkg, name);
      }
      probeCount = list.size();
    } catch (Exception e) {
      /* fall through to known packages */
    }

    for (String pkg : KNOWN_PACKAGES) {
      if (seen.containsKey(pkg)) continue;
      try {
        ApplicationInfo ai = pm.getApplicationInfo(pkg, 0);
        if (ai == null) continue;
        seen.put(pkg, String.valueOf(pm.getApplicationLabel(ai)));
        knownCount++;
      } catch (Exception e) {
        /* not installed */
      }
    }

    for (Map.Entry<String, String> en : seen.entrySet()) {
      JSObject o = new JSObject();
      o.put("name", en.getValue());
      o.put("pkg", en.getKey());
      arr.put(o);
    }

    ret.put("apps", arr);
    ret.put("probe", probeCount);
    ret.put("known", knownCount);
    call.resolve(ret);
  }
}
