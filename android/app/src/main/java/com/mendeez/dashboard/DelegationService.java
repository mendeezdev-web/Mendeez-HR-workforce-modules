package com.mendeez.dashboard;

import com.google.androidbrowserhelper.locationdelegation.LocationDelegationExtraCommandHandler;

/**
 * The bridge between the website and the phone. The website's alerts come through here as the app's notifications, and
 * when the website asks where the phone is, the answer is given under the app's own location permission.
 */
public class DelegationService extends com.google.androidbrowserhelper.trusted.DelegationService {
    @Override
    public void onCreate() {
        super.onCreate();
        registerExtraCommandHandler(new LocationDelegationExtraCommandHandler());
    }
}
