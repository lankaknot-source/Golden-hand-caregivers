# Golden-hand-caregivers

## Admin updates and app popups

The Windows admin app checks GitHub Releases for stable updates. The existing release workflow builds and publishes the installer and update metadata when a `v` tag matching `package.json` is pushed. Publishing a stable release makes it available to installed admin apps.

For app popups, deploy the Firestore rules from this repository and release the companion Flutter build that reads `app_announcements`. Test delivery to a single test account before sending to a role. Recipients dismiss each popup once per installation, and the app stops showing it after the 30-day expiration.

Use **User Database → Send app popup** for a role or all users. Open a user's **View Details → Send app popup** for an individual. When an approved profile has missing phone or NVQ data, the individual popup can link to the missing-details form. The form saves those details to the account and retains its approval.

## Three displays on Windows

1. In Windows Display settings choose **Extend** and arrange both monitors. Leave the admin window on the laptop.
2. Sign in as the main administrator. Open **Manage displays** in the header, select separate monitors for **Live Map** and **Live Operations**, then **Apply displays**. Either view can be set to **Off**.
3. Press **Ctrl + K** to search by profile details or temporary staff code. Use **Show on map** to follow a location and **Show all on map** to reset. Without an external map the original laptop map opens.
4. Press **Esc** on a wall window to close it or choose **Stop both displays**. Sign-out also closes both windows. After disconnecting a monitor select the outputs again.

Use displays only in a trusted area. Names stay on the laptop by default, as do contact details, but locations and assignment status are sensitive. Codes are session-local. Location data uses the existing live feeds and falls back to saved profile coordinates, which may be out of date. The clock and daily completion count use Sri Lanka time. Availability is based on approved staff and known assignments, not device connectivity.

The map requires graphics acceleration, WebGL 2 and internet access to tiles.openfreemap.org. The provider receives map tile requests for the visible area. Coverage and building heights vary by area. The existing laptop map remains available.

## Admin alerts and manual jobs in 1.0.23

- Main administrators can use **Add job** under **Manage Bookings** or **Manual Jobs**. Choose a verified staff member, press **Continue with selected** and enter the client, service, location and start time (laptop local time). Direct assignments do not create a website lead or open WhatsApp. Scheduled jobs have a reminder while the admin is signed in. Check availability and select **Start job** when due.
- **Website Leads** opens with all categories, newest submission first. The bell shows the last 50 notifications in the current session and has a volume control. **Test job alert** plays the loud clip on the laptop. Windows volume, notification settings and Do Not Disturb still apply. Alerts require the app to be running, connected and signed in as the main administrator. Opening, syncing or reconnecting does not intentionally replay historical records.
- Operations displays a six-second banner per notification group. The map cycles through staff with positions every ten seconds. Selecting a marker or choosing **Show on map** pauses the tour. Use **Resume tour** or **Staff tour** on the map to restart. Only enable **Show staff names on map** in a trusted room. Client names and phone numbers stay off the screens.
- Before a live rollout review the updated Firestore rules for `manual_assignments` against the companion app. The local rules limit the collection to the verified main admin. The desktop installer does not deploy Firestore rules.
