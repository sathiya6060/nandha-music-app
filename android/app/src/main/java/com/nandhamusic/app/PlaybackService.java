package com.nandhamusic.app;
import android.app.*;
import android.content.Intent;
import android.media.session.MediaSession;
import android.media.session.PlaybackState;
import android.os.*;
public class PlaybackService extends Service {
  public static final String ACTION_START="com.nandhamusic.app.PLAYBACK_START";
  public static final String ACTION_STOP="com.nandhamusic.app.PLAYBACK_STOP";
  private MediaSession session;
  public IBinder onBind(Intent i){return null;}
  public int onStartCommand(Intent intent,int flags,int startId){
    if(intent!=null&&ACTION_STOP.equals(intent.getAction())){stopForeground(true);stopSelf();return START_NOT_STICKY;}
    String title=intent!=null?intent.getStringExtra("title"):null;
    if(session==null){session=new MediaSession(this,"NandhaMusic");session.setActive(true);}
    session.setPlaybackState(new PlaybackState.Builder().setState(PlaybackState.STATE_PLAYING,0,1f).setActions(PlaybackState.ACTION_PLAY|PlaybackState.ACTION_PAUSE|PlaybackState.ACTION_SKIP_TO_NEXT|PlaybackState.ACTION_SKIP_TO_PREVIOUS).build());
    NotificationManager nm=(NotificationManager)getSystemService(NOTIFICATION_SERVICE);
    if(Build.VERSION.SDK_INT>=26)nm.createNotificationChannel(new NotificationChannel("playback","Playback",NotificationManager.IMPORTANCE_LOW));
    Notification.Builder b=Build.VERSION.SDK_INT>=26?new Notification.Builder(this,"playback"):new Notification.Builder(this);
    Notification n=b.setContentTitle(title!=null?title:"Nandha Music").setContentText("Playing").setSmallIcon(android.R.drawable.ic_media_play).setOngoing(true).build();
    if(Build.VERSION.SDK_INT>=29)startForeground(1,n,android.content.pm.ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PLAYBACK);else startForeground(1,n);
    return START_STICKY;
  }
  public void onDestroy(){if(session!=null){session.setActive(false);session.release();}super.onDestroy();}
}
