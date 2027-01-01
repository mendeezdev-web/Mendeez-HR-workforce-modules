package com.mendeez.dashboard;

import android.Manifest;
import android.content.Context;
import android.content.pm.PackageManager;
import android.location.Location;
import android.os.Build;

import androidx.annotation.NonNull;
import androidx.work.Constraints;
import androidx.work.ExistingPeriodicWorkPolicy;
import androidx.work.NetworkType;
import androidx.work.PeriodicWorkRequest;
import androidx.work.WorkManager;
import androidx.work.Worker;
import androidx.work.WorkerParameters;

import com.google.android.gms.location.LocationServices;
import com.google.android.gms.location.Priority;
import com.google.android.gms.tasks.CancellationTokenSource;
import com.google.android.gms.tasks.Tasks;

import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.concurrent.TimeUnit;

/**
 * Runs about every 15 minutes, also when the app is closed, but only after the person turned shift location on.
 * Each run first ASKS the server whether this person's shift is running. Only when the server says yes does it read
 * the phone's location once and send it. Outside the shift nothing is read. If the server no longer knows the key
 * (answer 401), the key is forgotten and these runs stop. A failed run is simply left for the next period.
 */
public class ShiftLocationWorker extends Worker {
    private static final String WORK = "shift-location";
    // the server is always the site this app was built for; it is never taken from a link
    private static final String PING_URL = "https://" + BuildConfig.SITE_HOST + "/api/workforce/ping";
    private static final int TIMEOUT_MS = 15_000;
    private static final int LOCATION_WAIT_SECONDS = 30;

    public ShiftLocationWorker(@NonNull Context context, @NonNull WorkerParameters params) {
        super(context, params);
    }

    /** Starts the 15-minute runs (needs an internet connection). Calling it again keeps the one schedule. */
    static void schedule(Context context) {
        Constraints online = new Constraints.Builder().setRequiredNetworkType(NetworkType.CONNECTED).build();
        PeriodicWorkRequest request =
                new PeriodicWorkRequest.Builder(ShiftLocationWorker.class, 15, TimeUnit.MINUTES)
                        .setConstraints(online)
                        .build();
        WorkManager.getInstance(context.getApplicationContext())
                .enqueueUniquePeriodicWork(WORK, ExistingPeriodicWorkPolicy.UPDATE, request);
    }

    /** Turns everything off: forgets the key and stops the runs. */
    static void turnOff(Context context) {
        ShiftStore.forget(context);
        WorkManager.getInstance(context.getApplicationContext()).cancelUniqueWork(WORK);
    }

    /** Has the person allowed location (exact or approximate)? */
    static boolean hasLocation(Context context) {
        return granted(context, Manifest.permission.ACCESS_FINE_LOCATION)
                || granted(context, Manifest.permission.ACCESS_COARSE_LOCATION);
    }

    /** Has the person allowed location "all the time"? Phones before Android 10 have no such separate choice. */
    static boolean hasAlways(Context context) {
        return Build.VERSION.SDK_INT < 29 || granted(context, Manifest.permission.ACCESS_BACKGROUND_LOCATION);
    }

    private static boolean granted(Context context, String permission) {
        return context.checkSelfPermission(permission) == PackageManager.PERMISSION_GRANTED;
    }

    @NonNull
    @Override
    public Result doWork() {
        Context context = getApplicationContext();
        String key = ShiftStore.key(context);
        if (key == null) {
            // turned off: nothing to do, and no reason to keep waking up
            WorkManager.getInstance(context).cancelUniqueWork(WORK);
            return Result.success();
        }
        // the person took the permission back in Android's settings: do nothing
        if (!hasLocation(context) || !hasAlways(context)) return Result.success();

        try {
            // Step A, the question: is this person's shift running right now?
            Reply answer = post(key, new JSONObject());
            if (answer.status == 401) {
                turnOff(context);
                return Result.success();
            }
            if (answer.status != 200) return Result.success();
            if (!new JSONObject(answer.body).optBoolean("track", false)) return Result.success();

            // Step B, only during the shift: read the location once and send it
            Location here = currentLocation(context);
            if (here == null) return Result.success();
            JSONObject body = new JSONObject()
                    .put("lat", here.getLatitude())
                    .put("lng", here.getLongitude())
                    .put("acc", (double) here.getAccuracy());
            if (post(key, body).status == 401) turnOff(context);
        } catch (Exception e) {
            // no internet, a bad answer, no location: leave it for the next period (never retried in a loop)
        }
        return Result.success();
    }

    /** One fresh location, waited for at most 30 seconds. Null when the phone cannot say where it is. */
    private static Location currentLocation(Context context) throws Exception {
        CancellationTokenSource stop = new CancellationTokenSource();
        try {
            return Tasks.await(
                    LocationServices.getFusedLocationProviderClient(context)
                            .getCurrentLocation(Priority.PRIORITY_HIGH_ACCURACY, stop.getToken()),
                    LOCATION_WAIT_SECONDS, TimeUnit.SECONDS);
        } finally {
            stop.cancel(); // stops the GPS if we gave up waiting; does nothing if the answer already came
        }
    }

    private static final class Reply {
        final int status;
        final String body;

        Reply(int status, String body) {
            this.status = status;
            this.body = body;
        }
    }

    /** Sends one JSON message to the server with the key in the Authorization header. */
    private static Reply post(String key, JSONObject json) throws IOException {
        HttpURLConnection connection = (HttpURLConnection) new URL(PING_URL).openConnection();
        try {
            connection.setConnectTimeout(TIMEOUT_MS);
            connection.setReadTimeout(TIMEOUT_MS);
            connection.setInstanceFollowRedirects(false); // the key goes to our own site only
            connection.setRequestMethod("POST");
            connection.setRequestProperty("Authorization", "Bearer " + key);
            connection.setRequestProperty("Content-Type", "application/json");
            connection.setDoOutput(true);
            byte[] bytes = json.toString().getBytes(StandardCharsets.UTF_8);
            connection.setFixedLengthStreamingMode(bytes.length);
            try (OutputStream out = connection.getOutputStream()) {
                out.write(bytes);
            }
            int status = connection.getResponseCode();
            return new Reply(status, status == 200 ? read(connection.getInputStream()) : "");
        } finally {
            connection.disconnect();
        }
    }

    /** Reads the server's answer as text. The answer is tiny; anything past 64 KB is ignored. */
    private static String read(InputStream stream) throws IOException {
        try (InputStream in = stream) {
            ByteArrayOutputStream text = new ByteArrayOutputStream();
            byte[] buffer = new byte[4096];
            int n;
            while (text.size() < 65_536 && (n = in.read(buffer)) != -1) text.write(buffer, 0, n);
            return text.toString("UTF-8");
        }
    }
}
