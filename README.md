# Golden-hand-caregivers

## Admin updates and app popups

The Windows admin app checks GitHub Releases for stable updates. The existing release workflow builds and publishes the installer and update metadata when a `v` tag matching `package.json` is pushed. Publishing a stable release makes it available to installed admin apps.

For app popups, deploy the Firestore rules from this repository and release the companion Flutter build that reads `app_announcements`. Test delivery to a single test account before sending to a role. Recipients dismiss each popup once per installation, and the app stops showing it after the 30-day expiration.

Use **User Database → Send app popup** for a role or all users. Open a user's **View Details → Send app popup** for an individual. When an approved profile has missing phone or NVQ data, the individual popup can link to the missing-details form. The form saves those details to the account and retains its approval.

## Full-screen Live Operations on this PC

On a trusted PC with internet access, sign in to the main administrator dashboard and click **Live Operations** above the sidebar navigation. You can also select **Manage displays → This PC → Live Operations · Full screen here**. A single monitor is enough. The board uses this PC's own dashboard data, sound settings and alerts. It leaves external displays and any active sharing session running.

Press **Esc** or **Exit full screen** to return to the dashboard. Anyone who can use the keyboard can return to the signed-in account. Sign out when leaving the computer. For a display without an admin session, use the paired mode below.

## Live Operations on a separate PC

Use Golden Hand Admin v1.0.24 or later on both devices. The spare PC only needs its primary monitor. Both machines must be on a trusted private network that allows devices to communicate.

1. Leave the admin dashboard on the laptop. If the HDMI monitor already shows **Live Map**, leave it running. Otherwise select **Extend** in Windows, then use **Manage displays → This PC** to assign the map to HDMI. Leave local **Live Operations** off.
2. On the laptop, select the header display button, **Another PC**, the Wi-Fi or Ethernet address and **Start sharing**. Keep the laptop awake and signed in as the main administrator.
3. On the spare PC, open **Live Operations → Display only** from the sign-in screen. Enter the private IPv4 address shown on the laptop and choose **Connect to laptop**. No admin sign-in is needed on this PC.
4. Compare all eight characters on both screens. Select **Codes match · Allow** only for your own PC with an identical code. Decline unexpected requests.
5. The PC shows the operations board, including active manual assignments, and plays local alert sounds. Use **Sound on** to mute or **Esc** to exit. **Stop sharing** ends the remote session independently of HDMI. Signing out ends all displays.

Sharing uses TLS 1.3 on TCP port 47831 on the selected address. If Windows asks, allow access on your trusted private network only. Do not forward the port on the router. Guest Wi-Fi isolation may block the connection. The PC receives counts, temporary codes, districts, statuses, activity times and predefined alerts. Keep the screen in a trusted room.

After a dropped connection the PC hides the board and retries automatically using a temporary in-memory ticket and the pinned certificate. If the laptop changes address, restarts or stays disconnected, stop and restart sharing and pair again. Alerts during an outage are not replayed. Check the laptop notification history for missed events.

## GPS fixes and nearby places

The administrator uses the newest valid position for each person from Firestore `live_locations` and Realtime Database `locations`. Timestamped records take priority over untimed records. The last changed position wins ties. If neither feed supplies usable coordinates, the map can show the saved profile position. A display heartbeat does not indicate that the phone has sent another GPS fix. Check **Last update** on the map.

The dashboard popup and 3D map card use an offline Sri Lanka place index. **Mapped site** means the coordinate falls in a mapped hospital or clinic boundary. **Near** gives an approximate distance to a mapped edge, point or locality. GPS errors and incomplete or outdated coverage can affect the result. A point inside a boundary cannot verify entry into a building. The place name stays off Live Operations.

Place data © OpenStreetMap contributors, via Geofabrik, licensed under [ODbL 1.0](https://opendatacommons.org/licenses/odbl/1-0/). See [data notice](assets/lk-places-LICENSE.txt) and [derived database](assets/lk-places.js). To refresh the index, run `python3 scripts/build-places.py path/to/sri-lanka.osm.pbf` with osmium and shapely installed and update the source date in the notice.

## Three displays on Windows

1. In Windows Display settings choose **Extend** and arrange both monitors. Leave the admin window on the laptop.
2. Sign in as the main administrator. Open **Manage displays** in the header, select separate monitors for **Live Map** and **Live Operations**, then **Apply displays**. Either view can be set to **Off**.
3. Press **Ctrl + K** to search by profile details or temporary staff code. Use **Show on map** to follow a location and **Show all on map** to reset. Without an external map the original laptop map opens.
4. Press **Esc** on a wall window to close it or choose **Stop local displays**. Sign-out also closes both windows. After disconnecting a monitor select the outputs again.

Use displays only in a trusted area. Names stay on the laptop by default, as do contact details, but locations and assignment status are sensitive. Codes are session-local. Location data uses the existing live feeds and falls back to saved profile coordinates, which may be out of date. The clock and daily completion count use Sri Lanka time. Availability is based on approved staff and known assignments, not device connectivity.

The map requires graphics acceleration, WebGL 2 and internet access to tiles.openfreemap.org. The provider receives map tile requests for the visible area. Coverage and building heights vary by area. The existing laptop map remains available.

## Admin alerts and manual jobs in 1.0.23

- Main administrators can use **Add job** under **Manage Bookings** or **Manual Jobs**. Choose a verified staff member, press **Continue with selected** and enter the client, service, location and start time (laptop local time). Direct assignments do not create a website lead or open WhatsApp. Scheduled jobs have a reminder while the admin is signed in. Check availability and select **Start job** when due.
- **Website Leads** opens with all categories, newest submission first. The bell shows the last 50 notifications in the current session and has a volume control. **Test job alert** plays the loud clip on the laptop. Windows volume, notification settings and Do Not Disturb still apply. Alerts require the app to be running, connected and signed in as the main administrator. Opening, syncing or reconnecting does not intentionally replay historical records.
- Operations displays a six-second banner per notification group. The map cycles through staff with positions every ten seconds. Selecting a marker or choosing **Show on map** pauses the tour. Use **Resume tour** or **Staff tour** on the map to restart. Only enable **Show staff names on map** in a trusted room. Client names and phone numbers stay off the screens.
- Before a live rollout review the updated Firestore rules for `manual_assignments` against the companion app. The local rules limit the collection to the verified main admin. The desktop installer does not deploy Firestore rules.
