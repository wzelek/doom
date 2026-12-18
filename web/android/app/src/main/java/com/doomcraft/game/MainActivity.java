package com.doomcraft.game;

import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    private void exitApp() {
        super.onBackPressed();
    }

    // Hardware/gesture Back: let the web app decide (close settings/pause/
    // submenu first, pause a running match, leave end screens to the menu)
    // and only fall back to the native back action when the menu says exit.
    @Override
    public void onBackPressed() {
        if (bridge == null || bridge.getWebView() == null) {
            super.onBackPressed();
            return;
        }
        bridge.getWebView().evaluateJavascript(
            "(window.__androidBack ? window.__androidBack() : 'exit')",
            value -> {
                if (value == null || !value.contains("handled")) {
                    runOnUiThread(this::exitApp);
                }
            });
    }
}
