package com.mendeez.dashboard;

import android.Manifest;
import android.app.Activity;
import android.content.Intent;
import android.graphics.Typeface;
import android.net.Uri;
import android.os.Bundle;
import android.provider.Settings;
import android.view.View;
import android.widget.Button;
import android.widget.LinearLayout;
import android.widget.ScrollView;
import android.widget.TextView;

import java.util.regex.Pattern;

/**
 * The one screen where a person turns shift location with the app closed on or off. The website opens it with a
 * link: mendeez://shift-location?token=KEY&who=NAME to turn it on, mendeez://shift-location?off=1 to turn it off.
 * Turning on always asks the person first, then Android asks twice (location, then "all the time"). The key is
 * stored and the 15-minute runs start only after both were allowed; if either is refused nothing is stored.
 */
public class ShiftLocationActivity extends Activity {
    private static final Pattern KEY = Pattern.compile("[A-Za-z0-9_-]{32,128}");
    private static final int ASK_LOCATION = 1;
    private static final int ASK_ALWAYS = 2;

    private String key; // from the link; kept in memory only until the permissions are granted
    private TextView title;
    private TextView text;
    private Button first;
    private Button second;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        buildScreen();

        Uri link = getIntent().getData();
        if (link == null || !link.isHierarchical()
                || !"mendeez".equals(link.getScheme()) || !"shift-location".equals(link.getHost())) {
            showDone("This link is not valid. Open it again from My workspace.");
            return;
        }
        if ("1".equals(link.getQueryParameter("off"))) {
            ShiftLocationWorker.turnOff(this);
            showDone("Shift location with the app closed is off.");
            return;
        }
        String token = link.getQueryParameter("token");
        if (token == null || !KEY.matcher(token).matches()) {
            showDone("This link is not valid. Open it again from My workspace.");
            return;
        }
        key = token;

        String who = cleanName(link.getQueryParameter("who"));
        title.setText(who.isEmpty() ? "Turn on shift location?" : "Turn on shift location for " + who + "?");
        text.setText("Mendeez reads this phone's location during your shift only, about every 15 minutes, also when "
                + "the app is closed. Outside your shift it reads nothing.\n\n"
                + "Android will ask twice: first for location, then to allow it \"all the time\".");
        first.setText("Continue");
        first.setOnClickListener(v -> askLocation());
        second.setText("Not now");
        second.setOnClickListener(v -> finish());
        second.setVisibility(View.VISIBLE);
    }

    /** First question: location. Skipped when it was already allowed. */
    private void askLocation() {
        if (ShiftLocationWorker.hasLocation(this)) {
            askAlways();
        } else {
            requestPermissions(new String[] {
                    Manifest.permission.ACCESS_FINE_LOCATION, Manifest.permission.ACCESS_COARSE_LOCATION
            }, ASK_LOCATION);
        }
    }

    /** Second question, on its own as Android 11 and later require: location "all the time". */
    private void askAlways() {
        if (ShiftLocationWorker.hasAlways(this)) {
            turnOn();
        } else {
            requestPermissions(new String[] {Manifest.permission.ACCESS_BACKGROUND_LOCATION}, ASK_ALWAYS);
        }
    }

    @Override
    public void onRequestPermissionsResult(int request, String[] permissions, int[] results) {
        super.onRequestPermissionsResult(request, permissions, results);
        // what counts is what Android now says is allowed, not the answer list (which can come back empty)
        if (request == ASK_LOCATION) {
            if (ShiftLocationWorker.hasLocation(this)) askAlways(); else refused();
        } else if (request == ASK_ALWAYS) {
            if (ShiftLocationWorker.hasLocation(this) && ShiftLocationWorker.hasAlways(this)) turnOn(); else refused();
        }
    }

    /** Both permissions are granted: only now is the key stored and the 15-minute runs started. */
    private void turnOn() {
        if (key == null) return;
        ShiftStore.save(this, key);
        ShiftLocationWorker.schedule(this);
        showDone("On. You can close this.");
    }

    private void refused() {
        showDone("Not turned on: Android did not allow location all the time. You can try again from My workspace.");
        // after two refusals Android stops asking, so offer the way to the app's own settings page
        second.setText("Open settings");
        second.setOnClickListener(v -> {
            startActivity(new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS,
                    Uri.fromParts("package", getPackageName(), null)));
            finish();
        });
        second.setVisibility(View.VISIBLE);
    }

    /** A closing message with one Done button. */
    private void showDone(String message) {
        title.setText("Shift location");
        text.setText(message);
        first.setText("Done");
        first.setOnClickListener(v -> finish());
        second.setVisibility(View.GONE);
    }

    /** The name comes from the link, so it is only shown: trimmed, without line breaks, and not too long. */
    private static String cleanName(String name) {
        if (name == null) return "";
        String clean = name.replaceAll("\\p{Cntrl}", " ").trim();
        return clean.length() > 60 ? clean.substring(0, 60) : clean;
    }

    /** A title, a text and two buttons, built here so the app needs no layout files. */
    private void buildScreen() {
        int pad = Math.round(24 * getResources().getDisplayMetrics().density);

        title = new TextView(this);
        title.setTextSize(22);
        title.setTypeface(Typeface.DEFAULT_BOLD);
        text = new TextView(this);
        text.setTextSize(16);
        text.setPadding(0, pad / 2, 0, pad);
        first = new Button(this);
        second = new Button(this);
        second.setVisibility(View.GONE);

        LinearLayout column = new LinearLayout(this);
        column.setOrientation(LinearLayout.VERTICAL);
        column.setPadding(pad, pad, pad, pad);
        column.addView(title);
        column.addView(text);
        column.addView(first);
        column.addView(second);

        ScrollView page = new ScrollView(this);
        page.setFitsSystemWindows(true); // keeps the content clear of the status and navigation bars
        page.addView(column);
        setContentView(page);
    }
}
