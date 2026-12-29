package com.ledgeentry.ledgeentry;

import android.Manifest;
import android.content.pm.PackageManager;
import android.media.MediaRecorder;
import android.util.Base64;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.IOException;

@CapacitorPlugin(
    name = "AudioRecorder",
    permissions = {
        @Permission(alias = "microphone", strings = { Manifest.permission.RECORD_AUDIO })
    }
)
public class AudioRecorder extends Plugin {

    private MediaRecorder recorder;
    private File outputFile;
    private long startedAt;

    private boolean granted() {
        return getActivity() != null &&
            getActivity().checkSelfPermission(Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED;
    }

    @PluginMethod
    public void start(PluginCall call) {
        if (recorder != null) {
            call.reject("already recording");
            return;
        }
        if (!granted()) {
            requestPermissionForAlias("microphone", call, "startGranted");
            return;
        }
        doStart(call);
    }

    @PermissionCallback
    public void startGranted(PluginCall call) {
        if (!granted()) {
            call.reject("permission denied");
            return;
        }
        doStart(call);
    }

    private void doStart(PluginCall call) {
        try {
            File dir = new File(getContext().getCacheDir(), "memos");
            if (!dir.exists() && !dir.mkdirs()) {
                call.reject("cannot create cache dir");
                return;
            }
            outputFile = new File(dir, "memo_" + System.currentTimeMillis() + ".m4a");
            MediaRecorder r = new MediaRecorder();
            r.setAudioSource(MediaRecorder.AudioSource.MIC);
            r.setOutputFormat(MediaRecorder.OutputFormat.MPEG_4);
            r.setAudioEncoder(MediaRecorder.AudioEncoder.AAC);
            r.setAudioEncodingBitRate(64000);
            r.setAudioSamplingRate(44100);
            r.setOutputFile(outputFile.getAbsolutePath());
            r.prepare();
            r.start();
            recorder = r;
            startedAt = System.currentTimeMillis();
            JSObject out = new JSObject();
            out.put("started", true);
            call.resolve(out);
        } catch (Exception e) {
            call.reject("start failed: " + e.getMessage(), e);
        }
    }

    @PluginMethod
    public void stop(PluginCall call) {
        MediaRecorder r = recorder;
        if (r == null) {
            call.reject("not recording");
            return;
        }
        recorder = null;
        long lengthMs = System.currentTimeMillis() - startedAt;
        try {
            r.stop();
        } catch (Exception ignored) {
        }
        r.reset();
        r.release();

        if (outputFile == null || !outputFile.exists() || outputFile.length() == 0) {
            call.reject("no audio captured");
            return;
        }
        try {
            String dataUrl = "data:audio/mp4;base64," + Base64.encodeToString(readAll(outputFile), Base64.NO_WRAP);
            JSObject out = new JSObject();
            out.put("dataUrl", dataUrl);
            out.put("lengthMs", lengthMs);
            call.resolve(out);
        } catch (IOException e) {
            call.reject("read failed: " + e.getMessage(), e);
        } finally {
            if (outputFile != null) {
                outputFile.delete();
            }
        }
    }

    private static byte[] readAll(File f) throws IOException {
        ByteArrayOutputStream bos = new ByteArrayOutputStream((int) f.length());
        FileInputStream in = new FileInputStream(f);
        try {
            byte[] buf = new byte[8192];
            int n;
            while ((n = in.read(buf)) != -1) {
                bos.write(buf, 0, n);
            }
        } finally {
            in.close();
        }
        return bos.toByteArray();
    }

    @Override
    protected void handleOnPause() {
        if (recorder != null) {
            try {
                recorder.stop();
            } catch (Exception ignored) {
            }
            recorder.reset();
            recorder.release();
            recorder = null;
            if (outputFile != null) {
                outputFile.delete();
                outputFile = null;
            }
        }
    }

    @Override
    protected void handleOnDestroy() {
        handleOnPause();
    }
}