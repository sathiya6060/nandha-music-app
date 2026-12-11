package com.nandhamusic.app;
import android.os.Bundle;
import com.getcapacitor.BridgeActivity;
public class MainActivity extends BridgeActivity {
  @Override public void onCreate(Bundle savedInstanceState){
    registerPlugin(PlaybackPlugin.class);
    super.onCreate(savedInstanceState);
  }
}
