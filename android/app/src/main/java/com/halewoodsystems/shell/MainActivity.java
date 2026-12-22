package com.halewoodsystems.shell;

import android.app.Activity;
import android.content.Intent;
import android.graphics.Color;
import android.net.Uri;
import android.os.Bundle;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;

/** Halewood Systems app shell: opens the web app full-screen, keeps the owner's login, sends other links to the browser. */
public class MainActivity extends Activity {
    private WebView web;
    private String origin;

    @Override protected void onCreate(Bundle b) {
        super.onCreate(b);
        Uri u = Uri.parse(BuildConfig.APP_URL);
        origin = u.getScheme() + "://" + u.getHost();
        int bg = getResources().getColor(R.color.bg, null);
        getWindow().setStatusBarColor(bg);
        web = new WebView(this);
        web.setBackgroundColor(bg);
        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setDatabaseEnabled(true);
        web.setWebViewClient(new WebViewClient() {
            @Override public boolean shouldOverrideUrlLoading(WebView v, WebResourceRequest r) {
                String url = r.getUrl().toString();
                if (url.startsWith(origin + "/app") || url.startsWith(origin + "/start")) return false;
                try { startActivity(new Intent(Intent.ACTION_VIEW, r.getUrl())); } catch (Exception ignored) {}
                return true;
            }
            @Override public void onReceivedError(WebView v, WebResourceRequest r, WebResourceError e) {
                if (r.isForMainFrame()) v.loadDataWithBaseURL(null,
                    "<body style='background:#111;color:#fff;font-family:sans-serif;display:flex;align-items:center;justify-content:center;height:100vh;margin:0;text-align:center'><div><h2>" + getString(R.string.app_name) +
                    "</h2><p>No internet connection.<br>Δεν υπάρχει σύνδεση.</p><a style='color:#fff' href='" + BuildConfig.APP_URL + "'>Retry / Ξανά</a></div></body>", "text/html", "utf-8", null);
            }
        });
        setContentView(web);
        if (b != null) web.restoreState(b); else web.loadUrl(BuildConfig.APP_URL);
    }
    @Override protected void onSaveInstanceState(Bundle o) { super.onSaveInstanceState(o); web.saveState(o); }
    @Override public void onBackPressed() { if (web.canGoBack()) web.goBack(); else super.onBackPressed(); }
}
