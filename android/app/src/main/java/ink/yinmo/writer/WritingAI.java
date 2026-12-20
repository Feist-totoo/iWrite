package ink.yinmo.writer;

import android.content.Intent;
import android.database.Cursor;
import android.net.Uri;
import android.provider.DocumentsContract;
import android.provider.DocumentsContract.Document;
import android.util.AtomicFile;
import android.util.Base64;
import android.webkit.JavascriptInterface;
import android.security.keystore.*;
import javax.crypto.*;
import javax.crypto.spec.GCMParameterSpec;
import javax.net.ssl.HttpsURLConnection;
import java.io.*;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.security.KeyStore;
import java.util.*;
import java.util.concurrent.ConcurrentHashMap;
import org.json.*;

final class WritingAI {
    private final MainActivity host;
    private final Map<Integer,String> results=new ConcurrentHashMap<>();
    private final Map<String,Uri> documents=new ConcurrentHashMap<>();
    private int picker=-1;
    WritingAI(MainActivity activity){host=activity;}

    private AtomicFile file(String name){return new AtomicFile(new File(host.getNoBackupFilesDir(),name));}
    private void done(int ticket,Object value,String error){
        try{
            results.put(ticket,new JSONObject().put("value",value).put("error",error).toString());
            host.call("window.aiComplete?.("+ticket+")");
        }catch(Exception ignored){}
    }
    @JavascriptInterface public String take(int ticket){return results.remove(ticket);}
    @JavascriptInterface public void invoke(int ticket,String op,String id,String value){
        if(!id.matches("[0-9a-f]{64}")){done(ticket,null,"invalid");return;}
        if(op.equals("folder")){
            host.runOnUiThread(()->{
                if(picker!=-1){done(ticket,null,"busy");return;}
                try{
                    picker=ticket;
                    host.startActivityForResult(new Intent(Intent.ACTION_OPEN_DOCUMENT_TREE)
                        .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION),42);
                }catch(Exception e){picker=-1;done(ticket,null,"folder");}
            });
            return;
        }
        host.worker.execute(()->{
            try{done(ticket,dispatch(op,id,value),null);}
            catch(Exception e){
                String reason=String.valueOf(e.getMessage());
                done(ticket,null,reason.matches("[0-9]{3}|key|invalid|limit|folder")?reason:
                    op.equals("request")?"network":"store");
            }
        });
    }
    private Object dispatch(String op,String id,String value)throws Exception{
        AtomicFile keyfile=file("api-"+id+".bin"),log=file("chat-"+id+".bin");
        switch(op){
        case "has":return keyfile.getBaseFile().exists();
        case "load":return log.getBaseFile().exists()?new String(log.readFully(),StandardCharsets.UTF_8):"";
        case "save":
            if(value.length()>12*1024*1024)throw new IOException("limit");
            MainActivity.write(log,value.getBytes(StandardCharsets.UTF_8));return true;
        case "key":
            if(!value.matches("sk-[a-zA-Z0-9_-]{9,253}"))throw new IOException("invalid");
            MainActivity.write(keyfile,protect(id,value.getBytes(StandardCharsets.UTF_8),true));return true;
        case "forget":keyfile.delete();return !keyfile.getBaseFile().exists();
        case "request":
            String key;
            try{key=new String(protect(id,keyfile.readFully(),false),StandardCharsets.UTF_8);}
            catch(Exception e){throw new IOException("key");}
            return chat(key,value);
        case "file":
            Uri uri=documents.remove(value);
            if(uri==null)throw new IOException("folder");
            try(InputStream stream=host.getContentResolver().openInputStream(uri)){
                return Base64.encodeToString(read(stream,32*1024*1024),Base64.NO_WRAP);
            }
        case "release":documents.clear();return true;
        default:throw new IOException("invalid");
        }
    }
    private synchronized byte[] protect(String id,byte[] data,boolean encrypt)throws Exception{
        String alias="writing.deepseek.v1";
        KeyStore store=KeyStore.getInstance("AndroidKeyStore");
        store.load(null);
        if(!store.containsAlias(alias)&&encrypt){
            KeyGenerator gen=KeyGenerator.getInstance("AES","AndroidKeyStore");
            gen.init(new KeyGenParameterSpec.Builder(alias,KeyProperties.PURPOSE_ENCRYPT|KeyProperties.PURPOSE_DECRYPT)
                .setBlockModes("GCM").setEncryptionPaddings("NoPadding").setKeySize(256).build());
            gen.generateKey();
        }
        java.security.Key key=store.getKey(alias,null);
        Cipher cipher=Cipher.getInstance("AES/GCM/NoPadding");
        if(encrypt)cipher.init(Cipher.ENCRYPT_MODE,key);
        else cipher.init(Cipher.DECRYPT_MODE,key,new GCMParameterSpec(128,data,0,12));
        cipher.updateAAD(id.getBytes(StandardCharsets.US_ASCII));
        if(!encrypt)return cipher.doFinal(data,12,data.length-12);
        ByteArrayOutputStream bytes=new ByteArrayOutputStream();
        bytes.write(cipher.getIV());bytes.write(cipher.doFinal(data));return bytes.toByteArray();
    }
    private byte[] read(InputStream in,int limit)throws IOException{
        ByteArrayOutputStream out=new ByteArrayOutputStream();
        byte[] buf=new byte[16384];int n;
        long start=android.os.SystemClock.elapsedRealtime();
        while((n=in.read(buf))!=-1){
            if(out.size()+n>limit||android.os.SystemClock.elapsedRealtime()-start>120000)throw new IOException("limit");
            out.write(buf,0,n);
        }
        return out.toByteArray();
    }
    private JSONObject chat(String key,String body)throws Exception{
        byte[] bytes=body.getBytes(StandardCharsets.UTF_8);
        if(bytes.length>1024*1024)throw new IOException("limit");
        HttpsURLConnection con=(HttpsURLConnection)new URL("https://api.deepseek.com/chat/completions").openConnection();
        try{
            con.setInstanceFollowRedirects(false);con.setUseCaches(false);
            con.setConnectTimeout(15000);con.setReadTimeout(90000);
            con.setRequestMethod("POST");con.setDoOutput(true);
            con.setRequestProperty("Authorization","Bearer "+key);
            con.setRequestProperty("Content-Type","application/json");
            con.setFixedLengthStreamingMode(bytes.length);
            try(OutputStream out=con.getOutputStream()){out.write(bytes);}
            int status=con.getResponseCode();
            if(status!=200)throw new IOException(Integer.toString(status));
            try(InputStream in=con.getInputStream()){
                return new JSONObject(new String(read(in,2*1024*1024),StandardCharsets.UTF_8))
                    .getJSONArray("choices").getJSONObject(0);
            }
        }finally{con.disconnect();}
    }

    void picked(Uri root){
        final int ticket=picker;picker=-1;
        if(ticket<0)return;
        documents.clear();
        if(root==null){done(ticket,new JSONArray(),null);return;}
        host.worker.execute(()->{
            try{
                JSONArray list=new JSONArray();
                walk(root,DocumentsContract.getTreeDocumentId(root),"",list,new HashSet<>(),0);
                done(ticket,list,null);
            }catch(Exception e){documents.clear();done(ticket,null,"limit".equals(e.getMessage())?"limit":"folder");}
        });
    }
    private void walk(Uri root,String parent,String prefix,JSONArray list,Set<String> seen,int depth)throws Exception{
        if(depth>20||seen.size()>2000)throw new IOException("limit");
        if(!seen.add(parent))return;
        Uri dir=DocumentsContract.buildChildDocumentsUriUsingTree(root,parent);
        String[] cols={Document.COLUMN_DOCUMENT_ID,Document.COLUMN_DISPLAY_NAME,Document.COLUMN_MIME_TYPE,Document.COLUMN_SIZE};
        try(Cursor c=host.getContentResolver().query(dir,cols,null,null,null)){
            if(c==null)throw new IOException("folder");
            while(c.moveToNext()){
                String child=c.getString(0),name=c.getString(1);
                if(name==null||name.startsWith(".")||name.startsWith("~$")||name.contains("/")||name.contains("\\"))continue;
                if(Document.MIME_TYPE_DIR.equals(c.getString(2)))walk(root,child,prefix+name+"/",list,seen,depth+1);
                else if(name.matches("(?i).+\\.(docx?|txt)")){
                    if(list.length()>=1000)throw new IOException("limit");
                    String token=UUID.randomUUID().toString();
                    documents.put(token,DocumentsContract.buildDocumentUriUsingTree(root,child));
                    list.put(new JSONObject().put("name",name).put("path",prefix+name).put("token",token).put("size",c.getLong(3)));
                }
            }
        }
    }
}
