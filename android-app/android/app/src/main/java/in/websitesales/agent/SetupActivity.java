package in.websitesales.agent;

import android.content.Intent;
import android.os.Bundle;
import android.view.KeyEvent;
import android.view.View;
import android.view.inputmethod.EditorInfo;
import android.widget.Button;
import android.widget.EditText;
import android.widget.TextView;
import androidx.appcompat.app.AppCompatActivity;
import java.net.HttpURLConnection;
import java.net.URL;

/** First screen of a new install: asks for the website address and checks that our site answers there. */
public class SetupActivity extends AppCompatActivity {

    private EditText input;
    private TextView message;
    private Button connect;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        setContentView(R.layout.activity_setup);
        input = findViewById(R.id.address);
        message = findViewById(R.id.message);
        connect = findViewById(R.id.connect);
        String current = ServerAddress.get(this);
        if (savedInstanceState == null && current != null) input.setText(current);
        connect.setOnClickListener((v) -> submit());
        input.setOnEditorActionListener((v, action, event) -> {
            boolean enter = event != null && event.getKeyCode() == KeyEvent.KEYCODE_ENTER;
            boolean go = action == EditorInfo.IME_ACTION_GO || (enter && event.getAction() == KeyEvent.ACTION_DOWN);
            if (go && connect.isEnabled()) submit();
            return go || enter;
        });
    }

    private void submit() {
        String url = ServerAddress.clean(input.getText().toString());
        if (url == null) {
            show(R.string.setup_invalid);
            return;
        }
        connect.setEnabled(false);
        show(R.string.setup_checking);
        new Thread(() -> {
            boolean ok = isSalesSite(url);
            runOnUiThread(() -> {
                if (isFinishing() || isDestroyed()) return;
                connect.setEnabled(true);
                if (ok) open(url);
                else show(R.string.setup_unreachable);
            });
        }).start();
    }

    private void show(int text) {
        message.setText(text);
        message.setVisibility(View.VISIBLE);
    }

    private void open(String url) {
        ServerAddress.save(this, url);
        startActivity(new Intent(this, MainActivity.class).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TASK));
        finish();
    }

    private static boolean isSalesSite(String url) {
        HttpURLConnection c = null;
        try {
            c = (HttpURLConnection) new URL(url + "/api/health").openConnection();
            c.setConnectTimeout(15000);
            c.setReadTimeout(15000);
            c.setInstanceFollowRedirects(false);
            return c.getResponseCode() == 200 && "website-sales".equals(c.getHeaderField("X-App"));
        } catch (Exception e) {
            return false;
        } finally {
            if (c != null) c.disconnect();
        }
    }
}
