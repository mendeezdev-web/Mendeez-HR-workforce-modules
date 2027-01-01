package com.mendeez.dashboard;

import android.content.Context;
import android.content.SharedPreferences;

/**
 * Remembers one thing on the phone: the key that lets this phone send its shift location. No key stored means shift
 * location with the app closed is off. The key is kept in the app's private storage, is left out of phone backups
 * (res/xml/backup_rules.xml), and is never written to the log.
 */
final class ShiftStore {
    private static final String FILE = "shift_location";
    private static final String KEY = "key";

    private ShiftStore() {}

    private static SharedPreferences prefs(Context context) {
        return context.getApplicationContext().getSharedPreferences(FILE, Context.MODE_PRIVATE);
    }

    /** The stored key, or null when shift location is off. */
    static String key(Context context) {
        return prefs(context).getString(KEY, null);
    }

    static void save(Context context, String key) {
        prefs(context).edit().putString(KEY, key).apply();
    }

    static void forget(Context context) {
        prefs(context).edit().clear().apply();
    }
}
