package in.websitesales.agent;

import android.Manifest;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import androidx.core.app.ActivityCompat;
import androidx.core.content.ContextCompat;
import com.getcapacitor.BridgeActivity;
import com.getcapacitor.CapConfig;

public class MainActivity extends BridgeActivity {

    private static final int NOTIFICATIONS_REQUEST = 7001;
    private boolean needsSetup;

    @Override
    public void onCreate(Bundle savedInstanceState) {
        String url = ServerAddress.get(this);
        needsSetup = url == null;
        if (!needsSetup) {
            config = new CapConfig.Builder(this)
                .setServerUrl(url)
                .setErrorPath("offline.html?site=" + Uri.encode(url)) // so "Try again" knows where to go
                .setCaptureInput(true)
                .setAllowMixedContent(false)
                .create();
        }
        super.onCreate(savedInstanceState);
        if (needsSetup) {
            startActivity(new Intent(this, SetupActivity.class));
            finish();
            return;
        }
        // Android 13+: the "On duty — sharing location" notice needs this permission to be visible.
        if (Build.VERSION.SDK_INT >= 33
            && ContextCompat.checkSelfPermission(this, Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) {
            ActivityCompat.requestPermissions(this, new String[] { Manifest.permission.POST_NOTIFICATIONS }, NOTIFICATIONS_REQUEST);
        }
    }

    @Override
    protected void load() {
        if (!needsSetup) super.load(); // nothing to open until the address is known
    }
}
