package in.websitesales.agent;

import android.content.Context;
import android.content.SharedPreferences;
import android.content.res.AssetManager;
import java.io.BufferedReader;
import java.io.InputStreamReader;
import java.net.URI;
import java.nio.charset.StandardCharsets;
import java.util.Locale;
import org.json.JSONObject;

/** The website this app opens: typed once on the phone, or fixed when the app was built. */
final class ServerAddress {

    private static final String PREFS = "server";
    private static final String KEY = "url";

    private ServerAddress() {}

    static String get(Context context) {
        String saved = prefs(context).getString(KEY, null);
        return saved != null ? saved : builtIn(context);
    }

    static void save(Context context, String url) {
        prefs(context).edit().putString(KEY, url).commit(); // commit: MainActivity reads it straight away
    }

    /** Turns what a person types ("sales.shop.in/") into "https://sales.shop.in", or null if it can't be a site address. */
    static String clean(String typed) {
        if (typed == null) return null;
        String s = typed.trim();
        if (s.isEmpty()) return null;
        if (!s.contains("://")) s = "https://" + s;
        try {
            URI u = new URI(s);
            String scheme = u.getScheme().toLowerCase(Locale.ROOT);
            String host = u.getHost();
            if (host == null || u.getUserInfo() != null) return null;
            host = host.toLowerCase(Locale.ROOT);
            // Logins and GPS travel over this connection, so only https is accepted.
            if (!scheme.equals("https") || !host.contains(".")) return null;
            int port = u.getPort();
            return "https://" + host + (port == -1 || port == 443 ? "" : ":" + port);
        } catch (Exception e) {
            return null;
        }
    }

    /** server.url from the build (APP_SERVER_URL), if any. */
    private static String builtIn(Context context) {
        AssetManager assets = context.getAssets();
        try (BufferedReader r = new BufferedReader(new InputStreamReader(assets.open("capacitor.config.json"), StandardCharsets.UTF_8))) {
            StringBuilder text = new StringBuilder();
            for (String line; (line = r.readLine()) != null; ) text.append(line);
            JSONObject server = new JSONObject(text.toString()).optJSONObject("server");
            String url = server == null ? "" : server.optString("url", "");
            return url.isEmpty() ? null : url;
        } catch (Exception e) {
            return null;
        }
    }

    private static SharedPreferences prefs(Context context) {
        return context.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
    }
}
