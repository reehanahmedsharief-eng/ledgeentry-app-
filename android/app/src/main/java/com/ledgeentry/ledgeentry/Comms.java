package com.ledgeentry.ledgeentry;

import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.net.Uri;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

@CapacitorPlugin(name = "Comms")
public class Comms extends Plugin {

  @PluginMethod
  public void sms(PluginCall call) {
    String phone = call.getString("phone", "0").trim();
    String body = call.getString("body", "");
    if (!phone.matches("^[+]?[0-9\\-\\s()]*$") || phone.replaceAll("[^0-9]", "").length() < 7) {
      call.resolve(new JSObject().put("opened", false));
      return;
    }
    try {
      Intent i = new Intent(Intent.ACTION_SENDTO, Uri.parse("smsto:" + Uri.encode(phone)));
      if (body.isEmpty()) i.putExtra("sms_body", body);
      i.putExtra("sms_body", body);
      i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
      getContext().startActivity(i);
      call.resolve(new JSObject().put("opened", true));
    } catch (ActivityNotFoundException ex) {
      call.resolve(new JSObject().put("opened", false));
    }
  }
}