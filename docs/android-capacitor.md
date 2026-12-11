# Nandha Music Android APK (Capacitor)

Nandha Music இப்போது Capacitor 8 மூலம் Android app ஆக அமைக்கப்பட்டுள்ளது. Android application ID `com.nandhamusic.app`; API 24 (Android 7) மற்றும் அதற்கு மேல் ஆதரிக்கப்படுகிறது. இந்த project Android SDK 36-ஐ target செய்கிறது. Android Studio-வில் Android SDK Platform 36, Build-Tools, Platform-Tools ஆகியவற்றை நிறுவவும். [Capacitor Android setup](https://capacitorjs.com/docs/v8/android)

## Launcher icon மற்றும் splash screen

Launcher icon-க்கு `public/assets/nandha-logo.png`-இல் உள்ள orange N mark-ஐ அப்படியே பயன்படுத்தியுள்ளோம்; mark-ஐ மறுவடிவமைக்கவில்லை. Adaptive icon-இல் transparent orange mark முன்னணியிலும் Charcoal Slate `#1E293B` பின்னணியிலும் இருக்கும். Splash-இல் அதே mark மையத்தில் வைக்கப்பட்டு, அதன் அளவு 28% குறைக்கப்பட்டுள்ளது.

`assets/` folder-இல் source images உள்ளன. `assets/splash-system-icon.png` என்பது Android 12+ system splash-க்கான 1800×1800 transparent canvas; orange N pixels மாற்றமின்றி, முந்தைய system icon-ஐவிட சுமார் 40% சிறியதாகத் தோன்றும் padding சேர்க்கப்பட்டுள்ளது. `assets/splash-original.png` மற்றும் `assets/splash-dark-original.png` முந்தைய அளவிலான source copies. Android 12+ theme இந்த padded icon-ஐப் பயன்படுத்தும்; பழைய Android பதிப்புகள் குறைக்கப்பட்ட splash drawable-ஐப் பயன்படுத்தும். புதிய splash resource சேர்க்க APK-ஐ மீண்டும் build செய்து சாதனத்தில் reinstall செய்யவும். [Capacitor icon/splash guide](https://capacitorjs.com/docs/v8/guides/splash-screens-and-icons) [Android splash-screen behavior](https://developer.android.com/develop/ui/views/launch/splash-screen)

Source artwork-ஐ மாற்றிய பிறகு Android resources மற்றும் custom system-splash icon-ஐ மீண்டும் உருவாக்க:

```sh
npm run android:assets
```

## Supabase build configuration

Vite build நேரத்தில் `VITE_SUPABASE_URL` மற்றும் `VITE_SUPABASE_ANON_KEY` values-ஐ app bundle-க்குள் சேர்க்கும். இவை இல்லாமல் APK திறக்கலாம்; ஆனால் authentication மற்றும் Supabase backend அம்சங்கள் இயங்காது. Supabase project API settings-இலிருந்து project URL மற்றும் anon/publishable key-ஐ எடுத்து, repository root-இல் உள்ள உள்ளூர் `.env.local` கோப்பில் அமைக்கவும். `service_role` secret-ஐ ஒருபோதும் client app-இல் பயன்படுத்தவோ embed செய்யவோ கூடாது.

```dotenv
VITE_SUPABASE_URL=https://YOUR_PROJECT.supabase.co
VITE_SUPABASE_ANON_KEY=YOUR_PUBLIC_ANON_OR_PUBLISHABLE_KEY
```

`.env.local` Git-இல் சேராது. API keys-ஐ source files அல்லது commits-இல் வைக்க வேண்டாம்.

## முதல் முறை Android project உருவாக்குதல்

முன் தேவைகள்: Node.js 22.12+, npm, Java 21 JDK, Android SDK மற்றும் Android Studio. இந்த project Capacitor 8-ஐ பயன்படுத்துகிறது. `android/` native project-ஐ ஒருமுறை மட்டும் உருவாக்கவும்:

```sh
npm install
npx cap add android
npm run android:assets
npx cap sync android
```

## Debug APK உருவாக்குதல்

Web code அல்லது assets மாறும் ஒவ்வொரு முறையும் production bundle-ஐ உருவாக்கி native project-ஐ sync செய்ய வேண்டும். Linux/macOS-இல் ஒரே command:

```sh
npm run android:build:debug
```

இந்த command `npm run build`, `cap sync android`, பின்னர் Gradle `assembleDebug` ஆகியவற்றை இயக்கும். Windows-இல் terminal-இல் இதை இயக்கவும்:

```bat
npm run build
npx cap sync android
cd android
gradlew.bat assembleDebug
```

APK கிடைக்கும் இடம்:

```text
android/app/build/outputs/apk/debug/app-debug.apk
```

Debug APK உள்ளூர் சோதனைக்காக Android debug key-யால் sign செய்யப்படும். அதை Play Store release-ஆக வெளியிட முடியாது. [Android command-line build guide](https://developer.android.com/build/building-cmdline)

## Android Studio-வில் இயக்குதல்

`npm run android:open` மூலம் Android Studio-வில் native project-ஐத் திறக்கலாம். அல்லது repository-இன் `android/` folder-ஐ நேரடியாக Android Studio-வில் திறக்கவும். Emulator ஒன்றைத் தேர்ந்தெடுக்கவும் அல்லது USB debugging இயக்கிய Android phone-ஐ இணைத்து **Run** அழுத்தவும்.

APK-ஐ USB-connected device-இல் command line மூலம் நிறுவ:

```sh
adb install -r android/app/build/outputs/apk/debug/app-debug.apk
```

## Release வெளியீடு

Play Store அல்லது பொதுவான விநியோகத்துக்கு private signing key கொண்டு release build உருவாக்க வேண்டும். Android Studio-வின் **Build > Generate Signed Bundle / APK** வழியைப் பயன்படுத்தலாம். Keystore மற்றும் password-ஐ Git-இல் சேர்க்க வேண்டாம். Google Play-க்கு பொதுவாக signed Android App Bundle (`.aab`) தேவைப்படும்; Play Store-க்கு வெளியே நேரடியாக நிறுவ signed APK உருவாக்கலாம். அடுத்தடுத்த app updates-க்கும் அதே signing key தேவை. [Android app signing](https://developer.android.com/studio/publish/app-signing)

## Native password reset

தற்போதைய password-reset email, web app origin-க்கு திரும்பச் செல்கிறது. Android app-க்கு நேரடியாகத் திரும்ப வேண்டுமெனில் Supabase redirect allow-list-இல் Android URI சேர்த்து, Android deep-link handler அமைக்க வேண்டும். இவ்வேலை முடியும் வரை web password-reset நடத்தை மாற்றப்படவில்லை.
