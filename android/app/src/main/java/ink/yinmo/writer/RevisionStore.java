package ink.yinmo.writer;

import android.database.Cursor;
import android.database.sqlite.SQLiteDatabase;
import java.io.File;
import org.json.JSONArray;

// Only opaque random page ids and authenticated ciphertext enter this database.
// Split long rows well below the Android CursorWindow size.
final class RevisionStore {
    static String handle(File dir, String op, String input) {
        if("list".equals(op)||"restore".equals(op)||"daily".equals(op)){
            try{
                File folder=new File(dir,"Daily");
                if(!folder.isDirectory()&&!folder.mkdirs())return null;
                String[] names=folder.list((d,n)->n.matches("[0-9]{8}[.]ym"));
                if(names==null)return null;
                java.util.Arrays.sort(names,java.util.Collections.reverseOrder());
                if("list".equals(op)){
                    JSONArray days=new JSONArray();
                    for(String name:names)days.put(name.substring(0,8));
                    return days.toString();
                }
                JSONArray items=new JSONArray(input);
                String day=items.getString(0);
                if(!day.matches("[0-9]{8}"))return null;
                android.util.AtomicFile file=new android.util.AtomicFile(new File(folder,day+".ym"));
                if("restore".equals(op))return org.json.JSONObject.quote(new String(file.readFully(),java.nio.charset.StandardCharsets.UTF_8));
                if(!file.getBaseFile().exists()){
                    MainActivity.write(file,items.getString(1).getBytes(java.nio.charset.StandardCharsets.UTF_8));
                    for(int i=6;i<names.length;i++)new android.util.AtomicFile(new File(folder,names[i])).delete();
                }
                return "true";
            }catch(Exception e){return null;}
        }
        try (SQLiteDatabase db=SQLiteDatabase.openOrCreateDatabase(new File(dir,"revisions.sqlite"),null)) {
            JSONArray items=new JSONArray(input), output=new JSONArray();
            db.execSQL("CREATE TABLE IF NOT EXISTS pages(id TEXT,part INTEGER,body TEXT NOT NULL,PRIMARY KEY(id,part))");
            db.beginTransaction();
            try {
                boolean sweep="sweep".equals(op);
                if(sweep) db.execSQL("CREATE TEMP TABLE keep(id TEXT PRIMARY KEY)");
                for(int i=0;i<items.length();i++){
                    JSONArray pair=items.optJSONArray(i);
                    String key=pair==null ? items.getString(i) : pair.getString(0);
                    if(!key.matches("[a-f0-9]{32}")) throw new IllegalArgumentException();
                    if("put".equals(op)){
                        String body=pair.getString(1);
                        for(int pos=0;pos<body.length();pos+=262144)
                            db.execSQL("INSERT INTO pages VALUES(?,?,?)",new Object[]{key,pos,body.substring(pos,Math.min(pos+262144,body.length()))});
                    }else if("get".equals(op)){
                        StringBuilder buf=new StringBuilder();
                        try(Cursor c=db.rawQuery("SELECT body FROM pages WHERE id=? ORDER BY part",new String[]{key})){
                            while(c.moveToNext())buf.append(c.getString(0));
                        }
                        if(buf.length()>0)output.put(new JSONArray().put(key).put(buf.toString()));
                    }else if(sweep)db.execSQL("INSERT OR IGNORE INTO keep VALUES(?)",new Object[]{key});
                    else throw new IllegalArgumentException();
                }
                if(sweep&&items.length()>0)db.execSQL("DELETE FROM pages WHERE id NOT IN (SELECT id FROM keep)");
                db.setTransactionSuccessful();
            }finally{db.endTransaction();}
            return output.toString();
        }catch(Exception e){return null;}
    }
}
