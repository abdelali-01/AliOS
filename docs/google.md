# Google sign-in and Calendar

Optional. These steps are for whoever runs AliOS, done once. People using it never see them: each person connects their own calendar with one click.

1. In Google Cloud Console, enable the Google Calendar API and create an OAuth client of type "Web application".
2. Add both redirect URIs: `<APP_URL>/api/auth/google/callback` (sign-in) and `<APP_URL>/api/google/callback` (Calendar). Locally, `<APP_URL>` is `http://localhost:3000`, or `http://localhost:3310` for the demo.
3. Set `APP_URL`, `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET` in the environment and restart.

People then connect from Settings → Google Calendar, or from "Connect Google Calendar" in a meeting form, which comes back to the same page. Sign-in asks only for email and profile; calendar access is asked for only on Connect. Meetings saved with "Add to Google Calendar" become events with a Meet link.

