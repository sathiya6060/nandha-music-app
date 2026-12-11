package com.nandhamusic.app;
import android.content.Intent;
import android.os.Build;
import com.getcapacitor.*;
import com.getcapacitor.annotation.CapacitorPlugin;
@CapacitorPlugin(name="NandhaPlayback")
public class PlaybackPlugin extends Plugin {
  @PluginMethod public void start(PluginCall call){
    Intent i=new Intent(getContext(),PlaybackService.class).setAction(PlaybackService.ACTION_START).putExtra("title",call.getString("title","Nandha Music"));
    if(Build.VERSION.SDK_INT>=26)getContext().startForegroundService(i);else getContext().startService(i);
    call.resolve();
  }
  @PluginMethod public void stop(PluginCall call){
    getContext().startService(new Intent(getContext(),PlaybackService.class).setAction(PlaybackService.ACTION_STOP));
    call.resolve();
  }
}
