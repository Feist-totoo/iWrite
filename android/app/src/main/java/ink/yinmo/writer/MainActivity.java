package ink.yinmo.writer;

import android.app.Activity;
import android.content.*;
import android.content.pm.ApplicationInfo;
import android.content.res.Configuration;
import android.graphics.Color;
import android.graphics.Insets;
import android.net.*;
import android.os.Bundle;
import android.os.Build;
import android.os.Environment;
import android.provider.DocumentsContract;
import android.provider.MediaStore;
import android.widget.Toast;
import android.widget.FrameLayout;
import android.util.AtomicFile;
import android.util.Base64;
import android.view.*;
import android.webkit.*;
import org.json.JSONObject;
import java.io.*;
import java.net.InetSocketAddress;
import java.net.Socket;
import java.nio.charset.StandardCharsets;
import java.util.concurrent.*;

public class MainActivity extends Activity {
    final String origin="https://appassets.androidplatform.net/";
    final ExecutorService worker=Executors.newCachedThreadPool();
    WebView page;
    final WritingAI assistant=new WritingAI(this);
    FrameLayout viewport;
    ValueCallback<Uri[]> selection;
    AtomicFile library, previous;
    String exporting;
    String chapterCopy;
    volatile long paused;
    final ArrayBlockingQueue<String> outgoing=new ArrayBlockingQueue<>(1);
    volatile boolean busy=false;
    int insetTop, insetBottom, insetLeft, insetRight;
    boolean pageReady=false;
    PermissionRequest pendingCamera;
    volatile long scanUntil;
    boolean imeOpen=false;

    @Override public void onCreate(Bundle saved){
        super.onCreate(saved);
        boolean debuggable=(getApplicationInfo().flags & ApplicationInfo.FLAG_DEBUGGABLE)!=0;
        if(!debuggable)getWindow().addFlags(WindowManager.LayoutParams.FLAG_SECURE);
        library=new AtomicFile(new File(getNoBackupFilesDir(),"library.ym"));
        previous=new AtomicFile(new File(getNoBackupFilesDir(),"previous.ym"));
        if(debuggable)WebView.setWebContentsDebuggingEnabled(true);
        page=new WebView(this);
        viewport=new FrameLayout(this);
        viewport.addView(page,FrameLayout.LayoutParams.MATCH_PARENT,FrameLayout.LayoutParams.MATCH_PARENT);
        page.setImportantForAutofill(View.IMPORTANT_FOR_AUTOFILL_NO_EXCLUDE_DESCENDANTS);
        Window window=getWindow();
        if(Build.VERSION.SDK_INT>=29){
            window.setStatusBarContrastEnforced(false);
            window.setNavigationBarContrastEnforced(false);
        }
        if(Build.VERSION.SDK_INT>=30){
            // Extend WebView edge-to-edge and sync safe areas/IME padding with Web CSS vars.
            window.setDecorFitsSystemWindows(false);
            viewport.setOnApplyWindowInsetsListener((v,insets)->{
                Insets sys=insets.getInsets(WindowInsets.Type.systemBars()|WindowInsets.Type.displayCutout());
                Insets ime=insets.getInsets(WindowInsets.Type.ime());
                boolean imeVisible=insets.isVisible(WindowInsets.Type.ime())&&ime.bottom>0;
                imeOpen=imeVisible;
                v.setPadding(0,0,0,imeVisible?ime.bottom:0);
                float density=getResources().getDisplayMetrics().density;
                if(density<=0)density=1f;
                insetTop=toCssPx(sys.top,density);
                insetBottom=imeVisible?0:toCssPx(sys.bottom,density);
                insetLeft=toCssPx(sys.left,density);
                insetRight=toCssPx(sys.right,density);
                pushInsets();
                return WindowInsets.CONSUMED;
            });
        }
        WebSettings settings=page.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setAllowFileAccess(false);
        settings.setAllowContentAccess(false);
        settings.setCacheMode(WebSettings.LOAD_NO_CACHE);
        settings.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        settings.setSaveFormData(false);
        settings.setBlockNetworkLoads(true);
        page.setWebViewClient(new WebViewClient(){
            @Override public boolean shouldOverrideUrlLoading(WebView w, WebResourceRequest request){return true;}
            @Override public void onPageFinished(WebView view,String url){
                super.onPageFinished(view,url);
                pageReady=true;
                pushInsets();
            }
            @Override public WebResourceResponse shouldInterceptRequest(WebView w,WebResourceRequest request){
                String url=request.getUrl().toString();
                if(url.startsWith(origin)){
                    String path=url.substring(origin.length());
                    if(path.matches("[a-zA-Z0-9_-]+\\.(html|mjs|css|svg|png|webp)")){
                        String mime=path.endsWith("mjs")?"text/javascript":path.endsWith("svg")?"image/svg+xml":path.endsWith("png")?"image/png":path.endsWith("webp")?"image/webp":path.endsWith("css")?"text/css":"text/html";
                        try{return new WebResourceResponse(mime,"UTF-8",getAssets().open(path));}catch(IOException ignored){}
                    }
                }
                return new WebResourceResponse("text/plain","utf-8",new ByteArrayInputStream(new byte[0]));
            }
        });
        page.setWebChromeClient(new WebChromeClient(){
            @Override public void onPermissionRequest(PermissionRequest request){
                String[] resources=request.getResources();
                if(!origin.equals(request.getOrigin().toString()) || resources.length!=1 ||
                   !PermissionRequest.RESOURCE_VIDEO_CAPTURE.equals(resources[0]) || pendingCamera!=null ||
                   android.os.SystemClock.elapsedRealtime()>=scanUntil){
                    request.deny();return;
                }
                if(checkSelfPermission(android.Manifest.permission.CAMERA)==android.content.pm.PackageManager.PERMISSION_GRANTED){
                    scanUntil=0;request.grant(resources);
                }else{
                    pendingCamera=request;
                    requestPermissions(new String[]{android.Manifest.permission.CAMERA},73);
                }
            }
            @Override public void onPermissionRequestCanceled(PermissionRequest request){
                if(request==pendingCamera)pendingCamera=null;
            }
            @Override public boolean onShowFileChooser(WebView w,ValueCallback<Uri[]> result,FileChooserParams params){
                if(selection!=null)selection.onReceiveValue(null);
                selection=result;
                Intent intent=new Intent(Intent.ACTION_OPEN_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE).setType("*/*");
                for(String type:params.getAcceptTypes())if(type.startsWith("image/"))intent.setType("image/*");
                intent.putExtra(Intent.EXTRA_ALLOW_MULTIPLE,params.getMode()==FileChooserParams.MODE_OPEN_MULTIPLE);
                try{startActivityForResult(intent,11);} catch(Exception e){selection=null;result.onReceiveValue(null);}
                return true;
            }
        });
        page.addJavascriptInterface(new Bridge(),"AndroidInk");
        page.addJavascriptInterface(assistant,"WritingAI");
        setContentView(viewport);
        applyTheme(Color.rgb(28,29,31),true);
        viewport.requestApplyInsets();
        page.loadUrl(origin+"index.html");
    }
    @Override public void onAttachedToWindow(){
        super.onAttachedToWindow();
        if(viewport!=null)viewport.requestApplyInsets();
    }
    @Override public void onConfigurationChanged(Configuration config){
        super.onConfigurationChanged(config);
        if(viewport!=null)viewport.requestApplyInsets();
        pushInsets();
    }
    static int toCssPx(int px,float density){return px>0?(int)Math.ceil(px/density):0;}
    void pushInsets(){
        runOnUiThread(()->{
            if(!pageReady||page==null||isDestroyed())return;
            Configuration config=getResources().getConfiguration();
            boolean keyboard=config.keyboard==Configuration.KEYBOARD_QWERTY
                    &&config.hardKeyboardHidden!=Configuration.HARDKEYBOARDHIDDEN_YES;
            String js="(function(t,b,l,r,ime,keyboard){var d=document.documentElement,s=d.style;s.setProperty('--sat',t+'px');s.setProperty('--sab',b+'px');s.setProperty('--sal',l+'px');s.setProperty('--sar',r+'px');d.classList.toggle('ime-open',!!ime);if(window.applyInsets)window.applyInsets(t,b,l,r,!!ime,keyboard);})("+insetTop+","+insetBottom+","+insetLeft+","+insetRight+","+(imeOpen?"true":"false")+","+keyboard+");";
            page.evaluateJavascript(js,null);
        });
    }
    void call(String js){runOnUiThread(()->{if(!isDestroyed())page.evaluateJavascript(js,null);});}
    void exported(int status){exporting=null;call("window.exportDone?.("+status+")");}
    @Override protected void onActivityResult(int code,int status,Intent data){
        super.onActivityResult(code,status,data);
        Uri uri=status==RESULT_OK&&data!=null?data.getData():null;
        if(uri!=null&&!"content".equals(uri.getScheme()))uri=null;
        final Uri dest=uri;
        if(code==13&&chapterCopy!=null){
            String text=chapterCopy;
            chapterCopy=null;
            if(dest!=null)worker.execute(()->writeChapter(dest,"",text));
            return;
        }
        if(code==42){assistant.picked(dest);return;}
        if(code==11 && selection!=null){
            java.util.ArrayList<Uri> items=new java.util.ArrayList<>();
            if(status==RESULT_OK && data!=null && data.getClipData()!=null){
                ClipData clip=data.getClipData();
                for(int i=0;i<clip.getItemCount();i++){
                    Uri u=clip.getItemAt(i).getUri();
                    if(u!=null && "content".equals(u.getScheme()))items.add(u);
                }
            }else if(dest!=null)items.add(dest);
            selection.onReceiveValue(items.isEmpty()?null:items.toArray(new Uri[0]));selection=null;
        }else if(code==12&&exporting!=null){
            if(dest==null){exported(0);return;}
            String payload=exporting;
            worker.execute(()->{
                try(OutputStream stream=getContentResolver().openOutputStream(dest,"wt")){
                    if(stream==null)throw new IOException();
                    stream.write(Base64.decode(payload,Base64.DEFAULT));
                }catch(Exception e){exported(-1);return;}
                exported(1);
            });
        }
    }
    // Only an explicit export leaves the encrypted vault. No storage permission required.
    void writeChapter(Uri picked,String name,String text){
        ContentResolver resolver=getContentResolver();
        Uri file=picked;
        String folder=Environment.DIRECTORY_DOWNLOADS+"/想要写作";
        try{
            if(picked==null&&Build.VERSION.SDK_INT>=29){
                ContentValues values=new ContentValues();
                values.put(MediaStore.MediaColumns.DISPLAY_NAME,name);
                values.put(MediaStore.MediaColumns.MIME_TYPE,"text/plain");
                values.put(MediaStore.MediaColumns.RELATIVE_PATH,folder);
                values.put(MediaStore.MediaColumns.IS_PENDING,1);
                file=resolver.insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI,values);
            }
            if(file==null)throw new IOException();
            try(OutputStream stream=resolver.openOutputStream(file,"wt")){
                if(stream==null)throw new IOException();
                stream.write(text.getBytes(StandardCharsets.UTF_8));
            }
            if(picked==null&&Build.VERSION.SDK_INT>=29){
                ContentValues done=new ContentValues();
                done.put(MediaStore.MediaColumns.IS_PENDING,0);
                if(resolver.update(file,done,null,null)!=1)throw new IOException();
            }
        }catch(Exception e){
            if(picked==null&&file!=null)try{resolver.delete(file,null,null);}catch(Exception ignored){}
            runOnUiThread(()->Toast.makeText(this,"章节副本保存失败",Toast.LENGTH_LONG).show());
            return;
        }
        Uri initial=picked!=null?picked:DocumentsContract.buildDocumentUri(
            "com.android.externalstorage.documents","primary:"+folder);
        runOnUiThread(()->{
            if(isDestroyed())return;
            try{
                if(picked==null){
                    startActivity(new Intent(Intent.ACTION_VIEW).setDataAndType(initial,DocumentsContract.Document.MIME_TYPE_DIR));
                    return;
                }
            }catch(ActivityNotFoundException|SecurityException ignored){}
            try{
                startActivity(new Intent(Intent.ACTION_OPEN_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE)
                    .setType("text/plain").putExtra(DocumentsContract.EXTRA_INITIAL_URI,initial));
            }catch(Exception e){
                Toast.makeText(this,picked==null?"已保存到 下载/想要写作":"已保存到所选位置",Toast.LENGTH_LONG).show();
            }
        });
    }
    static void write(AtomicFile f,byte[] data)throws IOException{
        FileOutputStream output=f.startWrite();
        try{output.write(data);f.finishWrite(output);}
        catch(IOException e){f.failWrite(output);throw e;}
    }
    void applyTheme(int color,boolean dark){
        page.setBackgroundColor(color);
        viewport.setBackgroundColor(color);
        Window window=getWindow();
        if(Build.VERSION.SDK_INT>=30){
            window.setStatusBarColor(Color.TRANSPARENT);
            window.setNavigationBarColor(Color.TRANSPARENT);
            int light=WindowInsetsController.APPEARANCE_LIGHT_STATUS_BARS
                    |WindowInsetsController.APPEARANCE_LIGHT_NAVIGATION_BARS;
            WindowInsetsController c=window.getInsetsController();
            if(c!=null)c.setSystemBarsAppearance(dark?0:light,light);
        }else{
            window.setStatusBarColor(color);
            window.setNavigationBarColor(color);
            window.getDecorView().setSystemUiVisibility(dark?0:View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR|View.SYSTEM_UI_FLAG_LIGHT_NAVIGATION_BAR);
        }
    }
    // Only the wrapped random key travels with the device-local vault.
    synchronized String localKey(String wrapped) {
        final String alias="writing.library.v2";
        try {
            java.security.KeyStore store=java.security.KeyStore.getInstance("AndroidKeyStore");
            store.load(null);
            if(!store.containsAlias(alias)){
                if(!wrapped.isEmpty())return "";
                javax.crypto.KeyGenerator gen=javax.crypto.KeyGenerator.getInstance("AES","AndroidKeyStore");
                gen.init(new android.security.keystore.KeyGenParameterSpec.Builder(alias,
                    android.security.keystore.KeyProperties.PURPOSE_ENCRYPT|android.security.keystore.KeyProperties.PURPOSE_DECRYPT)
                    .setBlockModes("GCM").setEncryptionPaddings("NoPadding").setKeySize(256).build());
                gen.generateKey();
            }
            java.security.Key key=store.getKey(alias,null);
            javax.crypto.Cipher cipher=javax.crypto.Cipher.getInstance("AES/GCM/NoPadding");
            byte[] secret;
            if(wrapped.isEmpty()){
                secret=new byte[32];new java.security.SecureRandom().nextBytes(secret);
                cipher.init(javax.crypto.Cipher.ENCRYPT_MODE,key);
                wrapped=Base64.encodeToString(cipher.getIV(),Base64.NO_WRAP)+"."+Base64.encodeToString(cipher.doFinal(secret),Base64.NO_WRAP);
            }else{
                int pos=wrapped.indexOf('.');
                byte[] iv=Base64.decode(wrapped.substring(0,pos),Base64.NO_WRAP);
                cipher.init(javax.crypto.Cipher.DECRYPT_MODE,key,new javax.crypto.spec.GCMParameterSpec(128,iv));
                secret=cipher.doFinal(Base64.decode(wrapped.substring(pos+1),Base64.NO_WRAP));
            }
            return new JSONObject().put("secret",Base64.encodeToString(secret,Base64.NO_WRAP)).put("wrapped",wrapped).toString();
        }catch(Exception e){return "";}
    }
    @Override public void onRequestPermissionsResult(int code,String[] permissions,int[] results){
        super.onRequestPermissionsResult(code,permissions,results);
        if(code!=73||pendingCamera==null)return;
        PermissionRequest request=pendingCamera;
        pendingCamera=null;
        if(results.length==1&&results[0]==android.content.pm.PackageManager.PERMISSION_GRANTED&&
           android.os.SystemClock.elapsedRealtime()<scanUntil){
            request.grant(new String[]{PermissionRequest.RESOURCE_VIDEO_CAPTURE});
        }else request.deny();
        scanUntil=0;
    }
    class Bridge {
        @JavascriptInterface public void allowScan(boolean enabled){
            scanUntil=enabled?android.os.SystemClock.elapsedRealtime()+60000:0;
        }
        @JavascriptInterface public String modelName(){return Build.MODEL;}
        @JavascriptInterface public String deviceKey(String wrapped){return localKey(wrapped);}
        @JavascriptInterface public void theme(String hex,boolean dark){
            runOnUiThread(()->applyTheme(Color.parseColor(hex),dark));
        }
        @JavascriptInterface public void share(String text){
            runOnUiThread(()->startActivity(Intent.createChooser(new Intent(Intent.ACTION_SEND).setType("text/plain").putExtra(Intent.EXTRA_TEXT,text),"分享章节")));
        }
        @JavascriptInterface public synchronized String pages(String op,String input){
            return RevisionStore.handle(getNoBackupFilesDir(),op,input);
        }
        @JavascriptInterface public String load(boolean backup){
            AtomicFile f=backup?previous:library;
            try{return new String(f.readFully(),StandardCharsets.UTF_8);}
            catch(FileNotFoundException e){
                if(f.getBaseFile().exists())return "error";
                return backup?"":load(true);
            }catch(IOException e){return "error";}
        }
        @JavascriptInterface public boolean save(String data,boolean recover){
            try{
                if(!recover&&library.getBaseFile().exists())write(previous,library.readFully());
                write(library,data.getBytes(StandardCharsets.UTF_8));return true;
            }catch(Exception e){return false;}
        }
        @JavascriptInterface public void revealChapter(String title,String text){
            if(text==null||text.isEmpty()||text.length()>34*1024*1024)return;
            String clean=title.replaceAll("[\\\\/:*?\"<>|\\p{Cntrl}]","_");
            String name="章节-"+clean.substring(0,clean.offsetByCodePoints(0,Math.min(60,clean.codePointCount(0,clean.length()))))+".txt";
            if(Build.VERSION.SDK_INT>=29){
                worker.execute(()->writeChapter(null,name,text));
            }else runOnUiThread(()->{
                chapterCopy=text;
                try{
                    startActivityForResult(new Intent(Intent.ACTION_CREATE_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE)
                        .setType("text/plain").putExtra(Intent.EXTRA_TITLE,name),13);
                }catch(Exception e){
                    chapterCopy=null;
                    Toast.makeText(MainActivity.this,"无法打开文件管理器",Toast.LENGTH_LONG).show();
                }
            });
        }
        @JavascriptInterface public void exportFile(String name,String mime,String encoded){
            runOnUiThread(()->{
                exporting=encoded;
                try{
                    Intent intent=new Intent(Intent.ACTION_CREATE_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE)
                       .setType(mime).putExtra(Intent.EXTRA_TITLE,name);
                    startActivityForResult(intent,12);
                }catch(Exception e){exported(-1);}
            });
        }
        @JavascriptInterface public void discover(){
            worker.execute(()->{
                org.json.JSONArray found=new org.json.JSONArray();
                try{
                    ConnectivityManager cm=getSystemService(ConnectivityManager.class);
                    for(Network net:cm.getAllNetworks()){
                        NetworkCapabilities caps=cm.getNetworkCapabilities(net);
                        LinkProperties link=cm.getLinkProperties(net);
                        if(caps==null||link==null||caps.hasTransport(NetworkCapabilities.TRANSPORT_VPN)||
                           !(caps.hasTransport(NetworkCapabilities.TRANSPORT_WIFI)||caps.hasTransport(NetworkCapabilities.TRANSPORT_ETHERNET)))continue;
                        for(LinkAddress a:link.getLinkAddresses()){
                            if(!lan(a.getAddress().getHostAddress())||a.getPrefixLength()>30||a.getPrefixLength()<8)continue;
                            try(java.net.DatagramSocket socket=new java.net.DatagramSocket(null)){
                                net.bindSocket(socket);
                                socket.bind(new InetSocketAddress(a.getAddress(),0));
                                socket.setBroadcast(true);
                                byte[] target=a.getAddress().getAddress();
                                for(int i=a.getPrefixLength();i<32;i++)target[i/8]|=(byte)(128>>(i%8));
                                byte[] query="IWRITE_DISCOVER_V1".getBytes(StandardCharsets.US_ASCII);
                                socket.send(new java.net.DatagramPacket(query,query.length,java.net.InetAddress.getByAddress(target),47232));
                                IpPrefix range=new IpPrefix(a.getAddress(),a.getPrefixLength());
                                long until=android.os.SystemClock.elapsedRealtime()+1600;
                                while(android.os.SystemClock.elapsedRealtime()<until&&found.length()<12){
                                    socket.setSoTimeout((int)Math.max(1,until-android.os.SystemClock.elapsedRealtime()));
                                    java.net.DatagramPacket p=new java.net.DatagramPacket(new byte[64],64);
                                    socket.receive(p);
                                    String host=p.getAddress().getHostAddress();
                                    if(p.getPort()==47232&&range.contains(p.getAddress())&&lan(host)&&"IWRITE_HOST_V1".equals(new String(p.getData(),0,p.getLength(),StandardCharsets.US_ASCII)))found.put(host);
                                }
                            }catch(IOException ignored){}
                        }
                    }
                }catch(Exception ignored){}
                call("window.discoveryDone?.("+found.toString()+")");
            });
        }
        @JavascriptInterface public synchronized boolean connect(String ip){
            if(busy)return false;
            busy=true;
            outgoing.clear();
            worker.execute(()->exchange(ip));return true;
        }
        @JavascriptInterface public void answer(String box){outgoing.offer(box);}
        @JavascriptInterface public void minimize(){runOnUiThread(()->moveTaskToBack(true));}
    }

    static boolean tail(String ip){
        if(!ip.matches("100\\.[0-9]{1,3}\\.[0-9]{1,3}\\.[0-9]{1,3}")||ip.equals("100.100.100.100"))return false;
        String[] oct=ip.split("\\.");
        for(String s:oct)if(Integer.parseInt(s)>255||!Integer.toString(Integer.parseInt(s)).equals(s))return false;
        int n=Integer.parseInt(oct[1]);return n>=64&&n<=127;
    }
    boolean lan(String ip){
        if(!ip.matches("[0-9]{1,3}(\\.[0-9]{1,3}){3}"))return false;
        String[] p=ip.split("\\.");
        for(String n:p)if(Integer.parseInt(n)>255||!Integer.toString(Integer.parseInt(n)).equals(n))return false;
        int b=Integer.parseInt(p[1]);
        return p[0].equals("10")||p[0].equals("192")&&b==168||p[0].equals("172")&&b>=16&&b<=31;
    }
    void bindLocal(Socket socket,String ip)throws IOException{
        ConnectivityManager cm=getSystemService(ConnectivityManager.class);
        java.net.InetAddress target=java.net.InetAddress.getByName(ip);
        for(Network network:cm.getAllNetworks()){
            NetworkCapabilities caps=cm.getNetworkCapabilities(network);
            LinkProperties link=cm.getLinkProperties(network);
            if(caps==null||link==null||caps.hasTransport(NetworkCapabilities.TRANSPORT_VPN)||
               !(caps.hasTransport(NetworkCapabilities.TRANSPORT_WIFI)||caps.hasTransport(NetworkCapabilities.TRANSPORT_ETHERNET)))continue;
            for(LinkAddress addr:link.getLinkAddresses()){
                if(!lan(addr.getAddress().getHostAddress())||addr.getAddress().equals(target))continue;
                if(new IpPrefix(addr.getAddress(),addr.getPrefixLength()).contains(target)){
                    network.bindSocket(socket);
                    socket.bind(new InetSocketAddress(addr.getAddress(),0));
                    return;
                }
            }
        }
        throw new IOException();
    }
    boolean hasVpn(){
        ConnectivityManager cm=getSystemService(ConnectivityManager.class);
        Network active=cm.getActiveNetwork();
        NetworkCapabilities caps=cm.getNetworkCapabilities(active);
        LinkProperties link=cm.getLinkProperties(active);
        if(caps==null||link==null||!caps.hasTransport(NetworkCapabilities.TRANSPORT_VPN))return false;
        for(LinkAddress a:link.getLinkAddresses())if(tail(a.getAddress().getHostAddress()))return true;
        return false;
    }
    static String line(BufferedInputStream input,int limit)throws IOException{
        ByteArrayOutputStream buf=new ByteArrayOutputStream();
        for(int x;(x=input.read())!=-1 && buf.size()<=limit;){
            if(x==10)return buf.toString("US-ASCII");
            buf.write(x);
        }
        throw new IOException();
    }
    void exchange(String ip){
        String result="",err="请核对同步账号、密码和电脑端状态";
        try(Socket s=new Socket()){
            if(lan(ip)){
                err="请连接电脑所在的局域网，并检查电脑地址";
                bindLocal(s,ip);
            }else if(!tail(ip)||!hasVpn()){err="请先连接手机上的 Tailscale";throw new IOException();}
            err="电脑没有响应。请打开电脑端同步页，确认地址和网络一致。";
            s.connect(new InetSocketAddress(ip,47231),6000);
            if(!lan(ip)&&!tail(s.getLocalAddress().getHostAddress()))throw new IOException();
            err="请核对同步账号和密码。若已解绑或重置密码，请重新扫码登录";
            s.setSoTimeout(35000);
            BufferedInputStream in=new BufferedInputStream(s.getInputStream());
            String nonce=line(in,96);
            if(!nonce.matches("[0-9a-f]{96}"))throw new IOException();
            call("window.syncChallenge?.("+JSONObject.quote(nonce)+")");
            String request=outgoing.poll(25,TimeUnit.SECONDS);
            if(request==null||request.isEmpty())throw new IOException();
            s.getOutputStream().write((request+"\n").getBytes(StandardCharsets.US_ASCII));
            result=line(in,176*1024*1024);
            err="";
        }catch(Exception ignored){}finally{
            busy=false;
            call("window.syncFinish?.("+JSONObject.quote(result)+","+JSONObject.quote(err)+")");
        }
    }
    // Some Android WebViews deliver modified letters as IME events. Forward
    // only app commands, leaving typing, selection, AltGr and clipboard to the OS.
    @Override public boolean dispatchKeyEvent(KeyEvent event){
        int flags=KeyEvent.normalizeMetaState(event.getMetaState());
        if(pageReady && event.getAction()==KeyEvent.ACTION_DOWN
            && (flags & KeyEvent.META_CTRL_ON)!=0
            && (flags & (KeyEvent.META_ALT_ON|KeyEvent.META_META_ON))==0){
            boolean shifted=(flags & KeyEvent.META_SHIFT_ON)!=0;
            String key=switch(event.getKeyCode()){
                case KeyEvent.KEYCODE_L -> shifted?"l":null;
                case KeyEvent.KEYCODE_E -> shifted?"e":null;
                case KeyEvent.KEYCODE_D -> shifted?"d":null;
                case KeyEvent.KEYCODE_M -> shifted?"m":null;
                case KeyEvent.KEYCODE_B -> shifted?"b":null;
                case KeyEvent.KEYCODE_S -> shifted?null:"s";
                case KeyEvent.KEYCODE_N -> shifted?null:"n";
                case KeyEvent.KEYCODE_F -> "f";
                case KeyEvent.KEYCODE_SLASH -> shifted?null:"/";
                case KeyEvent.KEYCODE_LEFT_BRACKET, KeyEvent.KEYCODE_PAGE_UP -> shifted?null:"PageUp";
                case KeyEvent.KEYCODE_RIGHT_BRACKET, KeyEvent.KEYCODE_PAGE_DOWN -> shifted?null:"PageDown";
                default -> null;
            };
            if(key!=null){
                if(event.getRepeatCount()==0)call("window.tabletShortcut?.("+JSONObject.quote(key)+","+shifted+")");
                return true;
            }
        }
        return super.dispatchKeyEvent(event);
    }
    @Override public void onBackPressed(){call("window.backAction?.()");}
    @Override protected void onPause(){paused=System.currentTimeMillis();call("window.pauseInk?.()");super.onPause();}
    @Override protected void onResume(){
        super.onResume();
        if(paused!=0)call("window.resumeInk?.()");
        paused=0;
    }
    @Override protected void onDestroy(){worker.shutdownNow();page.destroy();super.onDestroy();}
}
