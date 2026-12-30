# SK Wellala Android app (phase 1)
Build: GitHub > Actions > "Android build" > Run workflow, then download the `sk-wellala` artifact.
Or open this `android` folder in Android Studio.
Backend: signs in with the existing Firebase accounts (REST) and calls https://wellbiopaper.lk/api,
so the website's permission rules apply. No separate database.
The debug APK installs as a separate "preview" app. The AAB is unsigned: sign it with your keystore before publishing.
