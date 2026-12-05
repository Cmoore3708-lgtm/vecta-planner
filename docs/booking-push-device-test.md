# Workshop Pro booking notification device test

Prepared 5 December 2026 against Main commit
`2a69c968ac37afed77b72717e1e56db9c13c59cf`.

Status: code and automated tests prepared locally. No notification, live booking,
database operation, branch push, merge or deployment has been performed for this
change. Chris must approve deployment and the device notification before the
live procedure below is run.

## What this fixes

The existing Main booking sender already includes both legacy service-worker
fields and the iOS declarative notification. Its device test used only the legacy
fields, sent `count: 0`, and omitted the booking sender's high urgency. That test
could clear the badge and did not exercise the same delivery path as a booking.

`api/_push.js` now provides a shared `bookingPushPayload` builder and
`sendBookingPushSubscription` sender. Both real bookings and manager device tests
use them. The real booking payload, unread query, manager-only recipients,
5-second transport timeout, high urgency and expired-subscription handling are
preserved. The existing Web Push TTL default is also preserved.

| Behaviour | Real booking | Manager device test |
| --- | --- | --- |
| Declarative marker | `web_push: 8030` | Same |
| Notification text | New booking awaiting review | Clearly labelled synthetic test |
| Badge fields | Actual unread count in `count`, `app_badge` and `notification.app_badge` | `1` in all three fields |
| Declarative destination | `https://vecta-planner.vercel.app/?view=websiteRequests` | Same |
| Legacy worker destination | `/?view=websiteRequests` | Same |
| Sound preference | `notification.silent: false` | Same; device settings still apply |
| Transport | High urgency; 5-second request timeout | Same shared sender |
| Recipients | Saved manager subscriptions | Exactly the requested saved subscription |
| Test identity | No test tag | `vecta-push-test` in both formats |

The test creates no booking. Its synthetic badge is a diagnostic value, not an
extra unread booking. Opening Workshop Pro refreshes the real unread count, which
may replace the test badge with another number or clear it.

The test endpoint is also used by mechanics. The saved subscription's audience
selects the behaviour; a browser-supplied audience does not. Mechanics retain
their existing zero-badge, relative-navigation setup test so this manager change
does not redirect their phones into Main. Authentication, POST-only access and
same-origin checks remain in place.

## Why the locked-phone check matters

Apple's declarative format allows a compatible iPhone to present the notification
and badge without launching the service worker. Declarative Web Push is supported
for installed Home Screen web apps on iOS 18.4 and later. Older supported browsers
can continue to use the legacy fields through the existing service worker.
See [WebKit's format and compatibility guidance](https://webkit.org/blog/16535/meet-declarative-web-push/).

The payload does not request mutable processing. Apple documents that an absent
or false `mutable` value allows automatic notification display. See
[Apple's WWDC25 explanation](https://developer.apple.com/videos/play/wwdc2025/235/).

The API's `{ "ok": true }` means that the push service accepted the request. It
does not establish that the phone displayed it. This distinction is explicit in
[RFC 8030, section 5](https://www.rfc-editor.org/rfc/rfc8030.html#section-5).

A badge that appears only after opening Workshop Pro does not pass the background
badge test: the app can refresh that count in the foreground.

## Automated verification

Run from the repository root with the locked dependencies installed and Node 24:

```sh
node --test tests/regression/booking-push-delivery.test.js tests/regression/portal-refresh-notifications.test.js tests/regression/website-booking-count.test.js tests/regression/website-booking-recovery.test.js
```

The new regression tests invoke the actual API handler and booking sender, with
both database fetches and `web-push.sendNotification` replaced by synthetic mocks.
They also execute the deployed service-worker source in a worker-like context
with no open browser windows. They cover:

- Manager device-test/real-booking payload and transport parity, including the
  declarative format, fallback fields, absolute navigation and nonzero test badge.
- Exact saved-device targeting without a broadcast or booking creation.
- Real unread counts of zero, one and several bookings.
- HTTP method, authentication, origin, missing endpoint and missing subscription
  rejection; failed lookups and failed push requests cannot report success.
- Manager-only booking fan-out, permanent 404/410 subscription cleanup and
  independent handling of temporary failures.
- Legacy worker notification display, badge set/clear and click navigation.
- The existing mechanics test, including both mechanics aliases and a test
  triggered from another authenticated device.

The file is automatically included by the repository's regression-test runner.
The repository release gate remains required before an approved release. These
mocked checks do not simulate APNs, prove iOS presentation or exercise a physical
locked phone.

### Recorded results

On Node 24.22.3, the command above passed **49 of 49 tests**: the 9 new delivery
regressions and 40 existing booking/notification tests, with no failures or skips.
The same 9 new tests were also run against an isolated copy of the original Main
commit: 7 passed and 2 failed as expected. The failing checks expose the missing
`web_push: 8030` field and the old test's zero badge count. This confirms the tests
detect the pre-fix defect rather than merely accepting the refactor.

Syntax and diff whitespace checks passed. The complete release gate, hosted
preview and physical iPhone delivery have not been run for this local amendment.

## Locked iPhone verification — after approval

### 1. Prepare the correct installed app

Use the owner's **Workshop Pro Home Screen app**, not the customer VECTA app or a
normal Safari tab. Open it once and allow its existing automatic reconnection to
complete. Record the iOS version, installed app identity, deployed commit and
current badge value. Check that the saved target subscription has the manager
audience.

Do not press **Enable background alerts** merely to inspect the setup: that
existing button sends an immediate test. Automatic reconnection itself does not
send a notification. If permission or subscription setup is needed, arrange it
within the explicitly approved notification scope before starting the controlled
locked-phone test.

For the clearest badge result, start with no badge after normal inbox review. If
the icon already shows `1`, an unchanged `1` alone cannot establish that this test
updated the badge. Record this limitation rather than declaring a badge pass.

### 2. Check presentation settings

In **Settings → Notifications → Workshop Pro** (use the installed app's actual
name), enable **Allow Notifications**, **Lock Screen**, **Notification Centre**,
**Banners** and **Badges**. For this controlled test, turn off Focus/Do Not Disturb
and ensure the app is not being held for Scheduled Summary. Enable Sounds and
leave Silent mode off if checking the audible alert.

If a paired Apple Watch is in use, lock it or temporarily turn it off for this
test, or record that the Watch received the alert. Apple may route alerts to the
Watch while the phone is locked. See
[Apple's notification settings and device-routing guidance](https://support.apple.com/en-us/108274).
Notification and badge preferences are separate; see
[WebKit's badge permission guidance](https://webkit.org/blog/14112/badging-for-home-screen-web-apps/).

### 3. Leave Workshop Pro, then lock the phone

Return to the Home Screen normally, lock the phone and leave Workshop Pro closed.
Keep the phone connected to the internet. Allow it to remain locked for about a
minute before sending the test; record the actual interval. No phone-side timer
is used to trigger the request.

### 4. Send exactly one targeted test from a second device

After notification approval, use an authenticated owner session on the deployment
containing this change to call `POST /api/push-test` with the **confirmed iPhone
endpoint**. Record the send time in UK local time and the API result.

The ordinary setup button on a PC tests that PC's own subscription. It does not
select the iPhone. The existing on-phone setup action also calls `updateBadge()`
after sending, which can immediately replace the diagnostic badge. Neither is the
controlled locked-phone procedure.

The operator must confirm the exact iPhone subscription before sending. Do not
guess among Apple endpoints, send to all devices, or create a fake customer
booking. Keep subscription endpoints and authentication details out of shared
notes.

### 5. Observe before opening the app

Expect a single notification titled **VECTA booking notification test**, with:

> Test only — no new booking. Check the alert and badge before opening Workshop Pro.

Watch the Lock Screen/Notification Centre for up to 60 seconds and record the
arrival time and sound separately. Sixty seconds is a useful observation window,
not an Apple delivery guarantee. Record a late arrival as late.

Next unlock to the **Home Screen without tapping the notification or launching
Workshop Pro**. The Workshop Pro icon should already show **1**. Take a screenshot
or note the result before proceeding. A real booking arriving concurrently can
replace the count, so record any overlapping booking rather than treating the
test value as authoritative.

### 6. Check the destination and count recovery

Only after recording the badge, tap the test notification. It should open the
owner's **Website Bookings** view. There is no test booking to accept or delete.
The app may restore the real unread count when it opens; that is expected.

The test passes only when a visible notification arrives while Workshop Pro is
closed, its badge is present before app launch, and tapping opens the correct
view. The audible result is recorded separately because device settings control
sound.

| Observation | Interpretation / next check |
| --- | --- |
| API success, no phone alert | Server acceptance only. Check saved device, permission, network and presentation settings. |
| Locked-phone alert, missing badge | Delivery worked; inspect the badge setting and captured payload. |
| Badge appears only after opening Workshop Pro | Background badge verification failed or remains inconclusive. |
| Badge was already `1` before the send | Badge change is inconclusive; repeat only with approval and a distinguishable baseline. |
| Watch alerts but phone does not | Account for Apple's device routing before treating this as delivery failure. |
| Alert arrives but opens the wrong view | Delivery worked; navigation failed and must be investigated. |

Record: approved commit, iOS version, installed app name, network, initial badge,
send time, API result, alert time, sound, badge before app launch, opened view and
final actual unread count. Do not record credentials or full subscription URLs.

## Operator appendix: targeted request

This is reference code only; it has not been executed. Obtain the confirmed phone
endpoint from the installed app's active subscription using an authorised device
inspector, or existing authorised backend access with a verified device match.
There is no device picker in this amendment. A read-only inspector check is:

```js
const registration = await navigator.serviceWorker.ready;
const subscription = await registration.pushManager.getSubscription();
// Privately use subscription.endpoint to identify this device. Do not subscribe,
// request permission, or invoke the setup/test button during this inspection.
```

Once Chris has approved the notification and the phone is locked, an operator in
the authenticated owner browser on the correct deployment can issue one request:

```js
// iphoneEndpoint must be the previously confirmed saved iPhone endpoint.
const response = await fetch('/api/push-test', {
  method: 'POST',
  credentials: 'same-origin',
  headers: {'Content-Type': 'application/json'},
  body: JSON.stringify({endpoint: iphoneEndpoint})
});
const result = await response.json();
console.log({status: response.status, accepted: response.ok && result.ok === true});
```

Do not automatically retry an uncertain request. First check the phone and server
result to avoid sending multiple notifications outside the approved scope. A
successful response is still acceptance only, as described above.
