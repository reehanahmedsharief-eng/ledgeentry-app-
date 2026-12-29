package com.ledgeentry.ledgeentry;

import android.content.IntentFilter;
import android.graphics.Color;
import android.os.Bundle;
import android.webkit.WebSettings;
import android.webkit.WebView;

import com.getcapacitor.Bridge;
import com.getcapacitor.BridgeActivity;
import com.getcapacitor.community.database.sqlite.CapacitorSQLitePlugin;

public class MainActivity extends BridgeActivity {
    private GuideReceiver guideReceiver;
    @Override
    public void onCreate(Bundle savedInstanceState) {
        registerPlugin(CapacitorSQLitePlugin.class);
        registerPlugin(AudioRecorder.class);
        registerPlugin(PayOpen.class);
        registerPlugin(SharePdf.class);
        registerPlugin(ReminderNotifier.class);
        registerPlugin(Comms.class);
        super.onCreate(savedInstanceState);
        ReminderNotifier.ensureChannel(this);
        brandWebView();
        try {
            guideReceiver = new GuideReceiver();
            IntentFilter f = new IntentFilter();
            f.addAction(android.content.Intent.ACTION_SCREEN_ON);
            f.addAction(android.content.Intent.ACTION_USER_PRESENT);
            registerReceiver(guideReceiver, f);
        } catch (Exception ignored) {}
    }

    @Override
    public void onStop() {
        try { if (guideReceiver != null) unregisterReceiver(guideReceiver); guideReceiver = null; } catch (Exception ignored) {}
        super.onStop();
        Bridge bridge = getBridge();
        if (bridge != null) {
            WebView webView = bridge.getWebView();
            if (webView != null) {
                webView.clearCache(true);
            }
        }
    }

    private void brandWebView() {
        Bridge bridge = getBridge();
        if (bridge != null) {
            WebView webView = bridge.getWebView();
            if (webView != null) {
                webView.setBackgroundColor(Color.parseColor("#0A0E16"));
                webView.setLayerType(WebView.LAYER_TYPE_HARDWARE, null);
                webView.getSettings().setCacheMode(WebSettings.LOAD_NO_CACHE);
                webView.clearCache(true);
            }
        }
    }

}
